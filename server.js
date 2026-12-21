require("dotenv").config();

const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const sharp = require("sharp");
const Groq = require("groq-sdk");
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const cookieParser = require("cookie-parser");

const app = express();
app.set("trust proxy", 1);

const PORT = process.env.PORT || 3000;
const DAILY_INSPECTION_LIMIT = 10;
const SESSION_DAYS = 7;
const MODEL = "qwen/qwen3.8-27b";

if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is missing.");
    process.exit(1);
}

// -------------------- DATABASE --------------------

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
});

async function initializeDatabase() {
    await pool.query(`
        CREATE TABLE IF NOT EXISTS users (
            id UUID PRIMARY KEY,
            name VARCHAR(100) NOT NULL,
            email VARCHAR(255) UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            organization VARCHAR(150) DEFAULT '',
            job_role VARCHAR(100) DEFAULT 'Student',
            created_at TIMESTAMPTZ DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS sessions (
            id UUID PRIMARY KEY,
            user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            token_hash TEXT UNIQUE NOT NULL,
            expires_at TIMESTAMPTZ NOT NULL,
            created_at TIMESTAMPTZ DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS inspections (
            id UUID PRIMARY KEY,
            user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            product VARCHAR(255) DEFAULT 'Unknown product',
            condition VARCHAR(30) DEFAULT 'Review',
            severity VARCHAR(30) DEFAULT 'None',
            defect_category VARCHAR(100) DEFAULT 'General',
            defects JSONB DEFAULT '[]'::jsonb,
            defect_locations JSONB DEFAULT '[]'::jsonb,
            explanation TEXT DEFAULT '',
            recommendation TEXT DEFAULT '',
            confidence VARCHAR(30) DEFAULT 'Low',
            human_review_required BOOLEAN DEFAULT FALSE,
            review_notes TEXT DEFAULT '',
            reviewed BOOLEAN DEFAULT FALSE,
            image_filename VARCHAR(100) NOT NULL,
            image_data BYTEA,
            image_mime VARCHAR(50) DEFAULT 'image/jpeg',
            created_at TIMESTAMPTZ DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS inspections_user_date_idx
        ON inspections(user_id, created_at DESC);

        CREATE INDEX IF NOT EXISTS sessions_user_idx
        ON sessions(user_id);
    `);

    await pool.query(`
        ALTER TABLE inspections
        ADD COLUMN IF NOT EXISTS defect_locations JSONB
        DEFAULT '[]'::jsonb;

        ALTER TABLE inspections
        ADD COLUMN IF NOT EXISTS image_data BYTEA;

        ALTER TABLE inspections
        ADD COLUMN IF NOT EXISTS image_mime VARCHAR(50)
        DEFAULT 'image/jpeg';
    `);

    await pool.query(`
        ALTER TABLE users
        ADD COLUMN IF NOT EXISTS profile_photo BYTEA,
        ADD COLUMN IF NOT EXISTS profile_photo_mime VARCHAR(50);
    `);

    await pool.query("DELETE FROM sessions WHERE expires_at < NOW()");

    const oldImages = await pool.query(`
        SELECT id, image_filename
        FROM inspections
        WHERE image_data IS NULL
    `);

    let migrated = 0;

    for (const row of oldImages.rows) {
        try {
            const imagePath = path.join(uploadsDir, row.image_filename);

            if (!fs.existsSync(imagePath)) continue;

            const imageBuffer = await fs.promises.readFile(imagePath);

            await pool.query(
                `UPDATE inspections
                 SET image_data = $1,
                     image_mime = 'image/jpeg'
                 WHERE id = $2 AND image_data IS NULL`,
                [imageBuffer, row.id]
            );

            migrated++;
        } catch (error) {
            console.error(
                `Could not migrate image ${row.image_filename}:`,
                error.message
            );
        }
    }

    console.log(`Migrated ${migrated} older inspection images.`);
    console.log("PostgreSQL database initialized.");
}

// -------------------- GROQ AI --------------------

const groq = new Groq({
    apiKey: process.env.GROQ_API_KEY || "missing-key"
});

// -------------------- FOLDERS --------------------

const uploadsDir = path.join(__dirname, "uploads");

if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

// -------------------- MIDDLEWARE --------------------

app.use(cors({
    origin: true,
    credentials: true
}));

app.use(express.json({ limit: "10mb" }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "public")));

// -------------------- REQUEST COOLDOWNS --------------------

const inspectionRequests = new Map();
const insightsRequests = new Map();
const comparisonRequests = new Map();
const dailyInspectionRequests = new Map();

const INSPECTION_COOLDOWN = 15000;
const INSIGHTS_COOLDOWN = 15000;
const COMPARISON_COOLDOWN = 15000;

// -------------------- IMAGE UPLOAD --------------------

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        if (file.mimetype && file.mimetype.startsWith("image/")) {
            cb(null, true);
        } else {
            cb(new Error("Please upload a valid image."));
        }
    }
});

const profilePhotoUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const allowedTypes = [
            "image/jpeg",
            "image/png",
            "image/webp"
        ];

        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error("Profile photo must be JPG, PNG, or WebP."));
        }
    }
});

// -------------------- GENERAL HELPERS --------------------

function cleanAIResponse(text) {
    return text
        .replace(/```json/gi, "")
        .replace(/```/g, "")
        .trim();
}

function getClientKey(req) {
    return req.ip || req.socket.remoteAddress || "unknown";
}

function isOnCooldown(map, key, duration) {
    const now = Date.now();
    const previous = map.get(key);

    if (previous && now - previous < duration) {
        return true;
    }

    map.set(key, now);
    return false;
}

function checkGroqKey(res) {
    if (!process.env.GROQ_API_KEY) {
        res.status(500).json({
            success: false,
            message: "Groq API key is missing. Check your environment variables."
        });
        return false;
    }

    return true;
}

function sendGroqError(res, error, defaultMessage) {
    const status = error.status || error.statusCode;

    console.error("Groq API error:", {
        status,
        message: error.message
    });

    if (status === 401) {
        return res.status(401).json({
            success: false,
            message: "Groq API authentication failed. Check your API key."
        });
    }

    if (status === 403) {
        return res.status(403).json({
            success: false,
            message: "Groq API access denied."
        });
    }

    if (status === 429) {
        return res.status(429).json({
            success: false,
            message: "Groq API rate limit reached. Please wait."
        });
    }

    if (status === 400) {
        return res.status(400).json({
            success: false,
            message: "Groq could not process this request."
        });
    }

    if (status >= 500) {
        return res.status(503).json({
            success: false,
            message: "Groq AI is temporarily unavailable."
        });
    }

    return res.status(500).json({
        success: false,
        message: error.message || defaultMessage
    });
}

// -------------------- AUTHENTICATION HELPERS --------------------

function hashToken(token) {
    return crypto.createHash("sha256").update(token).digest("hex");
}

function setSessionCookie(res, token) {
    res.cookie("inspectra_session", token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
        path: "/"
    });
}

function clearSessionCookie(res) {
    res.clearCookie("inspectra_session", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/"
    });
}

async function createSession(userId, res) {
    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashToken(token);
    const expiresAt = new Date(
        Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000
    );

    await pool.query(
        `INSERT INTO sessions (id, user_id, token_hash, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [crypto.randomUUID(), userId, tokenHash, expiresAt]
    );

    setSessionCookie(res, token);
}

async function requireAuth(req, res, next) {
    try {
        const token = req.cookies?.inspectra_session;

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Please log in to continue."
            });
        }

        const result = await pool.query(
            `SELECT
                sessions.id AS session_id,
                users.id,
                users.name,
                users.email,
                users.organization,
                users.job_role
             FROM sessions
             JOIN users ON users.id = sessions.user_id
             WHERE sessions.token_hash = $1
             AND sessions.expires_at > NOW()`,
            [hashToken(token)]
        );

        if (result.rows.length === 0) {
            clearSessionCookie(res);

            return res.status(401).json({
                success: false,
                message: "Your session has expired. Please log in again."
            });
        }

        req.user = result.rows[0];
        req.sessionId = result.rows[0].session_id;

        next();

    } catch (error) {
        console.error("Authentication error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to verify your account."
        });
    }
}

// -------------------- DAILY INSPECTION LIMIT --------------------

function getDailyInspectionUsage(clientKey) {
    const today = new Date().toISOString().slice(0, 10);
    let record = dailyInspectionRequests.get(clientKey);

    if (!record || record.date !== today) {
        record = { date: today, count: 0 };
        dailyInspectionRequests.set(clientKey, record);
    }

    return record;
}

function reserveDailyInspection(clientKey) {
    const usage = getDailyInspectionUsage(clientKey);

    if (usage.count >= DAILY_INSPECTION_LIMIT) {
        return { allowed: false, remaining: 0 };
    }

    usage.count++;

    return {
        allowed: true,
        remaining: DAILY_INSPECTION_LIMIT - usage.count
    };
}

// -------------------- GROQ REQUEST --------------------

async function generateGroqResponse(messages, jsonMode = false) {
    const request = {
        model: MODEL,
        messages,
        temperature: 0.2,
        max_completion_tokens: 4096
    };

    if (jsonMode) {
        request.response_format = { type: "json_object" };
    }

    const response = await groq.chat.completions.create(request);
    const result = response.choices?.[0]?.message?.content;

    if (!result || !result.trim()) {
        throw new Error("Groq returned an empty AI response.");
    }

    return result;
}

// -------------------- NORMALIZE INSPECTION --------------------

function normalizeInspection(result) {
    const validConditions = ["Pass", "Fail", "Review"];
    const validSeverities = ["Minor", "Major", "Critical", "None"];

    let condition = validConditions.includes(result.condition)
        ? result.condition
        : "Review";

    const severity = validSeverities.includes(result.severity)
        ? result.severity
        : "None";

    const defects = Array.isArray(result.defects)
        ? result.defects
            .filter(item => typeof item === "string" && item.trim().length > 0)
            .map(item => item.trim())
        : [];

    const defectLocations = Array.isArray(result.defectLocations)
        ? result.defectLocations
            .filter(item => {
                if (!item || !Array.isArray(item.box_2d)) return false;
                if (item.box_2d.length !== 4) return false;

                const box = item.box_2d;

                return box.every(value =>
                    Number.isFinite(Number(value)) &&
                    Number(value) >= 0 &&
                    Number(value) <= 1000
                ) &&
                    Number(box[2]) > Number(box[0]) &&
                    Number(box[3]) > Number(box[1]);
            })
            .map(item => ({
                label: String(item.label || "Visible defect"),
                box_2d: item.box_2d.map(Number),
                confidence: ["High", "Medium", "Low"].includes(item.confidence)
                    ? item.confidence
                    : "Low"
            }))
        : [];

    const confidence = ["High", "Medium", "Low"].includes(result.confidence)
        ? result.confidence
        : "Low";

    let humanReviewRequired = result.humanReviewRequired === true;

    if (condition === "Pass" && (defects.length > 0 || defectLocations.length > 0)) {
        condition = "Review";
        humanReviewRequired = true;
    }

    if (condition === "Fail" && defects.length === 0 && defectLocations.length === 0) {
        condition = "Review";
        humanReviewRequired = true;
    }

    if (confidence === "Low") {
        condition = "Review";
        humanReviewRequired = true;
    }

    if (condition === "Review") {
        humanReviewRequired = true;
    }

    return {
        product: String(result.product || "Unknown product"),
        condition,
        severity,
        defectCategory: String(result.defectCategory || "General"),
        defects,
        defectLocations,
        explanation: String(result.explanation || "No explanation provided."),
        recommendation: String(
            result.recommendation || "Manual inspection recommended."
        ),
        confidence,
        humanReviewRequired
    };
}

// -------------------- DATABASE INSPECTION FORMAT --------------------

function formatInspection(row) {
    const defectLocations = row.defect_locations || [];

    return {
        id: row.id,
        product: row.product,
        condition: row.condition,
        severity: row.severity,
        defectCategory: row.defect_category,
        defects: row.defects || [],
        defectLocations,
        explanation: row.explanation,
        recommendation: row.recommendation,
        confidence: row.confidence,
        humanReviewRequired: row.human_review_required,
        reviewNotes: row.review_notes,
        reviewed: row.reviewed,
        date: row.created_at,
        createdAt: row.created_at,
        image_url: `/api/inspection-image/${row.image_filename}`,
        source: "server",
        inspection: {
            product: row.product,
            condition: row.condition,
            severity: row.severity,
            defectCategory: row.defect_category,
            defects: row.defects || [],
            defectLocations,
            explanation: row.explanation,
            recommendation: row.recommendation,
            confidence: row.confidence,
            humanReviewRequired: row.human_review_required
        }
    };
}

// -------------------- HOME --------------------

app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "index.html"));
});

// -------------------- HEALTH CHECK --------------------

app.get("/api/health", (req, res) => {
    res.json({
        success: true,
        message: "INSPECTRA AI server is running.",
        aiProvider: "Groq",
        model: MODEL,
        dailyInspectionLimit: DAILY_INSPECTION_LIMIT
    });
});

// ==================================================
// ACCOUNT ROUTES
// ==================================================

app.post("/api/auth/signup", async (req, res) => {
    try {
        const name = String(req.body.name || "").trim();
        const email = String(req.body.email || "").trim().toLowerCase();
        const password = String(req.body.password || "");

        if (name.length < 2 || name.length > 100) {
            return res.status(400).json({
                success: false,
                message: "Name must contain between 2 and 100 characters."
            });
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid email address."
            });
        }

        if (password.length < 8 || password.length > 128) {
            return res.status(400).json({
                success: false,
                message: "Password must contain at least 8 characters."
            });
        }

        const existing = await pool.query(
            "SELECT id FROM users WHERE email = $1",
            [email]
        );

        if (existing.rows.length > 0) {
            return res.status(409).json({
                success: false,
                message: "An account with this email already exists."
            });
        }

        const userId = crypto.randomUUID();
        const passwordHash = await bcrypt.hash(password, 12);

        await pool.query(
            `INSERT INTO users (id, name, email, password_hash)
             VALUES ($1, $2, $3, $4)`,
            [userId, name, email, passwordHash]
        );

        await createSession(userId, res);

        return res.status(201).json({
            success: true,
            message: "Your account has been created.",
            user: {
                id: userId,
                name,
                email,
                organization: "",
                job_role: "Student"
            }
        });

    } catch (error) {
        console.error("Signup error:", error);

        if (error.code === "23505") {
            return res.status(409).json({
                success: false,
                message: "An account with this email already exists."
            });
        }

        return res.status(500).json({
            success: false,
            message: "Unable to create your account."
        });
    }
});

app.post("/api/auth/login", async (req, res) => {
    try {
        const email = String(req.body.email || "").trim().toLowerCase();
        const password = String(req.body.password || "");

        const result = await pool.query(
            `SELECT id, name, email, password_hash, organization, job_role
             FROM users WHERE email = $1`,
            [email]
        );

        if (result.rows.length === 0) {
            return res.status(401).json({
                success: false,
                message: "Incorrect email or password."
            });
        }

        const user = result.rows[0];
        const validPassword = await bcrypt.compare(
            password,
            user.password_hash
        );

        if (!validPassword) {
            return res.status(401).json({
                success: false,
                message: "Incorrect email or password."
            });
        }

        await createSession(user.id, res);

        return res.json({
            success: true,
            message: "Login successful.",
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                organization: user.organization,
                job_role: user.job_role
            }
        });

    } catch (error) {
        console.error("Login error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to log in."
        });
    }
});

app.get("/api/auth/me", requireAuth, (req, res) => {
    res.json({
        success: true,
        user: {
            id: req.user.id,
            name: req.user.name,
            email: req.user.email,
            organization: req.user.organization,
            job_role: req.user.job_role
        }
    });
});

app.post("/api/auth/logout", requireAuth, async (req, res) => {
    try {
        await pool.query(
            "DELETE FROM sessions WHERE id = $1",
            [req.sessionId]
        );

        clearSessionCookie(res);

        return res.json({
            success: true,
            message: "You have been logged out."
        });

    } catch (error) {
        console.error("Logout error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to log out."
        });
    }
});

// -------------------- UPDATE PROFILE --------------------

app.patch("/api/profile", requireAuth, async (req, res) => {
    try {
        const name = String(req.body.name || "").trim();
        const organization = String(req.body.organization || "").trim();
        const jobRole = String(req.body.job_role || "Student").trim();

        const allowedRoles = [
            "Student",
            "Inspector",
            "Manager",
            "Engineer",
            "Administrator",
            "Other"
        ];

        if (name.length < 2 || name.length > 100) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid name."
            });
        }

        if (organization.length > 150 || !allowedRoles.includes(jobRole)) {
            return res.status(400).json({
                success: false,
                message: "Invalid profile information."
            });
        }

        const result = await pool.query(
            `UPDATE users
             SET name = $1, organization = $2, job_role = $3
             WHERE id = $4
             RETURNING id, name, email, organization, job_role`,
            [name, organization, jobRole, req.user.id]
        );

        return res.json({
            success: true,
            user: result.rows[0]
        });

    } catch (error) {
        console.error("Profile update error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to update your profile."
        });
    }
});

// ==================================================
// PROFILE PHOTO ROUTES
// ==================================================

app.get("/api/profile/photo", requireAuth, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT profile_photo, profile_photo_mime
             FROM users
             WHERE id = $1`,
            [req.user.id]
        );

        if (
            result.rows.length === 0 ||
            !result.rows[0].profile_photo
        ) {
            return res.status(404).json({
                success: false,
                message: "No profile photo found."
            });
        }

        res.setHeader(
            "Content-Type",
            result.rows[0].profile_photo_mime || "image/jpeg"
        );

        res.setHeader("Cache-Control", "private, no-store");

        return res.send(result.rows[0].profile_photo);

    } catch (error) {
        console.error("Profile photo retrieval error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load profile photo."
        });
    }
});

app.post(
    "/api/profile/photo",
    requireAuth,
    profilePhotoUpload.single("profilePhoto"),
    async (req, res) => {
        try {
            if (!req.file) {
                return res.status(400).json({
                    success: false,
                    message: "Please select a profile photo."
                });
            }

            const metadata = await sharp(req.file.buffer).metadata();
            const allowedFormats = ["jpeg", "png", "webp"];

            if (!allowedFormats.includes(metadata.format)) {
                return res.status(400).json({
                    success: false,
                    message: "Only JPG, PNG, and WebP images are allowed."
                });
            }

            const optimizedPhoto = await sharp(req.file.buffer)
                .rotate()
                .resize(512, 512, {
                    fit: "cover",
                    position: "centre"
                })
                .jpeg({ quality: 85 })
                .toBuffer();

            await pool.query(
                `UPDATE users
                 SET profile_photo = $1,
                     profile_photo_mime = $2
                 WHERE id = $3`,
                [optimizedPhoto, "image/jpeg", req.user.id]
            );

            return res.json({
                success: true,
                message: "Profile photo uploaded successfully."
            });

        } catch (error) {
            console.error("Profile photo upload error:", error);

            if (error.message && error.message.includes("Input buffer")) {
                return res.status(400).json({
                    success: false,
                    message: "The selected file is not a valid image."
                });
            }

            return res.status(500).json({
                success: false,
                message: "Unable to upload profile photo."
            });
        }
    }
);

app.delete("/api/profile/photo", requireAuth, async (req, res) => {
    try {
        await pool.query(
            `UPDATE users
             SET profile_photo = NULL,
                 profile_photo_mime = NULL
             WHERE id = $1`,
            [req.user.id]
        );

        return res.json({
            success: true,
            message: "Profile photo deleted successfully."
        });

    } catch (error) {
        console.error("Profile photo deletion error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to delete profile photo."
        });
    }
});

// -------------------- CHANGE PASSWORD --------------------

app.post("/api/profile/change-password", requireAuth, async (req, res) => {
    try {
        const currentPassword = String(req.body.currentPassword || "");
        const newPassword = String(req.body.newPassword || "");

        if (newPassword.length < 8 || newPassword.length > 128) {
            return res.status(400).json({
                success: false,
                message: "Your new password must contain at least 8 characters."
            });
        }

        const result = await pool.query(
            "SELECT password_hash FROM users WHERE id = $1",
            [req.user.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Account not found."
            });
        }

        const valid = await bcrypt.compare(
            currentPassword,
            result.rows[0].password_hash
        );

        if (!valid) {
            return res.status(401).json({
                success: false,
                message: "Your current password is incorrect."
            });
        }

        const newHash = await bcrypt.hash(newPassword, 12);

        await pool.query(
            "UPDATE users SET password_hash = $1 WHERE id = $2",
            [newHash, req.user.id]
        );

        await pool.query(
            "DELETE FROM sessions WHERE user_id = $1",
            [req.user.id]
        );

        clearSessionCookie(res);

        return res.json({
            success: true,
            message: "Password changed. Please log in again."
        });

    } catch (error) {
        console.error("Password change error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to change your password."
        });
    }
});

// -------------------- DELETE ACCOUNT --------------------

app.delete("/api/profile/account", requireAuth, async (req, res) => {
    const client = await pool.connect();
    let transactionStarted = false;

    try {
        const password = String(req.body.password || "");

        const result = await client.query(
            "SELECT password_hash FROM users WHERE id = $1",
            [req.user.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Account not found."
            });
        }

        const valid = await bcrypt.compare(
            password,
            result.rows[0].password_hash
        );

        if (!valid) {
            return res.status(401).json({
                success: false,
                message: "Incorrect password."
            });
        }

        await client.query("BEGIN");
        transactionStarted = true;

        await client.query(
            "DELETE FROM users WHERE id = $1",
            [req.user.id]
        );

        await client.query("COMMIT");
        transactionStarted = false;

        clearSessionCookie(res);

        return res.json({
            success: true,
            message: "Your account and inspection records have been deleted."
        });

    } catch (error) {
        if (transactionStarted) {
            await client.query("ROLLBACK").catch(() => {});
        }

        console.error("Account deletion error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to delete your account."
        });

    } finally {
        client.release();
    }
});

// ==================================================
// PRIVATE INSPECTION HISTORY
// ==================================================

app.get("/api/history", requireAuth, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT * FROM inspections
             WHERE user_id = $1
             ORDER BY created_at DESC
             LIMIT 50`,
            [req.user.id]
        );

        return res.json({
            success: true,
            history: result.rows.map(formatInspection)
        });

    } catch (error) {
        console.error("History error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load inspection history."
        });
    }
});

// -------------------- SAVE HUMAN REVIEW --------------------

app.patch("/api/history/:id/review", requireAuth, async (req, res) => {
    try {
        const id = req.params.id;

        if (!/^[0-9a-f-]{36}$/i.test(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid inspection ID."
            });
        }

        const condition = String(req.body.condition || "");
        const severity = String(req.body.severity || "");
        const reviewNotes = String(req.body.reviewNotes || "").slice(0, 2000);

        if (!["Pass", "Fail", "Review"].includes(condition)) {
            return res.status(400).json({
                success: false,
                message: "Invalid condition."
            });
        }

        if (!["None", "Minor", "Major", "Critical"].includes(severity)) {
            return res.status(400).json({
                success: false,
                message: "Invalid severity."
            });
        }

        const result = await pool.query(
            `UPDATE inspections
             SET condition = $1,
                 severity = $2,
                 review_notes = $3,
                 reviewed = TRUE
             WHERE id = $4 AND user_id = $5
             RETURNING id`,
            [condition, severity, reviewNotes, id, req.user.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Inspection record not found."
            });
        }

        return res.json({
            success: true,
            message: "Human review saved."
        });

    } catch (error) {
        console.error("Review save error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to save human review."
        });
    }
});

// -------------------- DELETE HISTORY RECORD --------------------

app.delete("/api/history/:id", requireAuth, async (req, res) => {
    try {
        const result = await pool.query(
            `DELETE FROM inspections
             WHERE id = $1 AND user_id = $2
             RETURNING id`,
            [req.params.id, req.user.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Inspection record not found."
            });
        }

        return res.json({
            success: true,
            message: "Inspection record and its image deleted."
        });

    } catch (error) {
        console.error("History deletion error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to delete inspection record."
        });
    }
});

// -------------------- CLEAR ALL HISTORY --------------------

app.delete("/api/history", requireAuth, async (req, res) => {
    try {
        await pool.query(
            "DELETE FROM inspections WHERE user_id = $1",
            [req.user.id]
        );

        return res.json({
            success: true,
            message: "Your inspection history has been cleared."
        });

    } catch (error) {
        console.error("Clear history error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to clear inspection history."
        });
    }
});

// -------------------- PRIVATE IMAGE ACCESS --------------------

app.get("/api/inspection-image/:filename", requireAuth, async (req, res) => {
    try {
        const filename = req.params.filename;

        if (!/^[a-f0-9-]+\.jpg$/i.test(filename)) {
            return res.status(400).json({
                success: false,
                message: "Invalid image filename."
            });
        }

        const result = await pool.query(
            `SELECT image_data, image_mime
             FROM inspections
             WHERE image_filename = $1
             AND user_id = $2`,
            [filename, req.user.id]
        );

        if (
            result.rows.length === 0 ||
            !result.rows[0].image_data
        ) {
            return res.status(404).json({
                success: false,
                message: "Image not found."
            });
        }

        res.setHeader(
            "Content-Type",
            result.rows[0].image_mime || "image/jpeg"
        );

        res.setHeader("Cache-Control", "private, no-store");

        return res.send(result.rows[0].image_data);

    } catch (error) {
        console.error("Private image error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load inspection image."
        });
    }
});

// ==================================================
// AI INSPECTION
// ==================================================

app.post(
    "/api/inspect",
    requireAuth,
    upload.single("productImage"),
    async (req, res) => {
        try {
            const clientKey = getClientKey(req);

            if (isOnCooldown(
                inspectionRequests,
                clientKey,
                INSPECTION_COOLDOWN
            )) {
                return res.status(429).json({
                    success: false,
                    message: "Please wait 15 seconds before another inspection."
                });
            }

            if (!req.file) {
                return res.status(400).json({
                    success: false,
                    message: "Please upload a valid product image."
                });
            }

            if (!checkGroqKey(res)) return;

            const dailyUsage = reserveDailyInspection(clientKey);

            if (!dailyUsage.allowed) {
                const tomorrow = new Date();
                tomorrow.setUTCHours(24, 0, 0, 0);

                return res.status(429).json({
                    success: false,
                    message: "Daily inspection limit reached. Try again after midnight UTC.",
                    dailyLimit: DAILY_INSPECTION_LIMIT,
                    remaining: 0,
                    resetAt: tomorrow.toISOString()
                });
            }

            const optimizedImage = await sharp(req.file.buffer)
                .rotate()
                .resize({
                    width: 1600,
                    height: 1600,
                    fit: "inside",
                    withoutEnlargement: true
                })
                .jpeg({ quality: 90, mozjpeg: true })
                .toBuffer();

            const base64Image = optimizedImage.toString("base64");

            const prompt = `
You are INSPECTRA AI, a careful visual quality-inspection assistant for many kinds of consumer and industrial products.

Inspect the ENTIRE uploaded image. First identify the main product and its visible parts. Then examine the visible product systematically, including edges, corners, joints, seams, surfaces, openings, labels, seals and packaging where present.

SUPPORTED PRODUCT TYPES INCLUDE (but are not limited to):
- Electronics and household appliances
- Food and agricultural products
- Manufactured and mechanical components
- Tools, furniture and consumer goods
- Bottles, containers, labels and packaging
- Textiles and other everyday products

VISUAL INSPECTION METHOD:
1. Describe the product and the parts that are actually visible.
2. Look for visible cracks, fractures, chips, dents, scratches, holes, warping, deformation, broken or missing parts, loose or misaligned components, poor joints, abnormal gaps, damaged seals, torn or crushed packaging, leakage, stains, corrosion, mold-like growth or foreign material.
3. Consider whether a mark may simply be a normal seam, texture, reflection, shadow, printed design or expected product feature. Do not call normal features defects.
4. Assess only what can be seen in this image. Do not infer hidden internal damage, electrical function, freshness, chemical safety, strength, dimensions or compliance with a standard from appearance alone.
5. Do not assume a universal tolerance. If acceptability depends on a specification, product model, food type, manufacturing tolerance or customer standard that was not supplied, explain the limitation and use Review when it affects the decision.
6. If the product is too small, blurred, dark, overexposed, partly hidden, cut off or shown from an inadequate angle to inspect reliably, use Review.
7. Do not invent defects. Only report an issue when there is visible evidence. If no significant visible defect is apparent and the image is clear enough for a visual check, Pass may be used.
8. Fail requires at least one clearly visible defect that materially affects visible quality or apparent completeness. Minor cosmetic marks should be described accurately and should not automatically be called major or critical.
9. Use Review rather than guessing whenever the evidence is uncertain.
10. Make the explanation specific: mention the visible evidence that supports the decision. Do not give generic claims.

DEFECT LOCATION:
For each clearly visible defect, provide a tight bounding box.
- box_2d format: [ymin, xmin, ymax, xmax].
- Coordinates must be integers from 0 to 1000.
- (0,0) is the top-left corner; (1000,1000) is the bottom-right corner.
- Boxes must cover the actual visible defect, not the whole product.
- Do not create a box when the location is uncertain.

DECISION CONSISTENCY:
- Pass: no significant visible defect found; defects and defectLocations must both be empty; confidence should normally be High or Medium.
- Fail: at least one clearly visible material defect is listed in defects; include a location when it can be identified reliably.
- Review: image quality, visibility, ambiguous evidence or missing product-specific acceptance criteria prevent a reliable Pass/Fail decision. Set humanReviewRequired to true.
- If you list any defect, do not return Pass.
- If confidence is Low, return Review and set humanReviewRequired to true.
- Critical is reserved for an obviously severe visible condition; do not exaggerate severity.

Return ONLY valid JSON in this exact structure:
{
  "product": "Identified product or Unknown product",
  "condition": "Pass or Fail or Review",
  "severity": "None or Minor or Major or Critical",
  "defectCategory": "Surface or Structural or Manufacturing or Packaging or Contamination or General",
  "defects": ["Specific visible finding, or empty array"],
  "defectLocations": [
    {
      "label": "Visible defect name",
      "box_2d": [200, 300, 450, 600],
      "confidence": "High or Medium or Low"
    }
  ],
  "explanation": "Evidence-based explanation of the decision and any visual limitations.",
  "recommendation": "Practical next action, including manual or specification-based checking when needed.",
  "confidence": "High or Medium or Low",
  "humanReviewRequired": false
}

Return JSON only. Do not include Markdown or text outside the JSON object.
`;

            const rawText = await generateGroqResponse([
                {
                    role: "user",
                    content: [
                        { type: "text", text: prompt },
                        {
                            type: "image_url",
                            image_url: {
                                url: `data:image/jpeg;base64,${base64Image}`
                            }
                        }
                    ]
                }
            ], true);

            let result;

            try {
                result = JSON.parse(cleanAIResponse(rawText));
            } catch (error) {
                console.error("AI JSON parsing error:", rawText);
                throw new Error("AI returned an invalid result. Please try another image.");
            }

            const inspection = normalizeInspection(result);
            const imageFilename = `${crypto.randomUUID()}.jpg`;
            const inspectionId = crypto.randomUUID();

            await pool.query(
                `INSERT INTO inspections (
                    id,
                    user_id,
                    product,
                    condition,
                    severity,
                    defect_category,
                    defects,
                    defect_locations,
                    explanation,
                    recommendation,
                    confidence,
                    human_review_required,
                    image_filename,
                    image_data,
                    image_mime
                ) VALUES (
                    $1, $2, $3, $4, $5, $6, $7,
                    $8, $9, $10, $11, $12, $13, $14, $15
                )`,
                [
                    inspectionId,
                    req.user.id,
                    inspection.product,
                    inspection.condition,
                    inspection.severity,
                    inspection.defectCategory,
                    JSON.stringify(inspection.defects),
                    JSON.stringify(inspection.defectLocations),
                    inspection.explanation,
                    inspection.recommendation,
                    inspection.confidence,
                    inspection.humanReviewRequired,
                    imageFilename,
                    optimizedImage,
                    "image/jpeg"
                ]
            );

            return res.json({
                success: true,
                id: inspectionId,
                inspection,
                imageUrl: `/api/inspection-image/${imageFilename}`,
                usage: {
                    dailyLimit: DAILY_INSPECTION_LIMIT,
                    remaining: dailyUsage.remaining
                }
            });

        } catch (error) {
            console.error("Inspection error:", error);
            return sendGroqError(res, error, "Inspection failed.");
        }
    }
);

// ==================================================
// BEFORE & AFTER COMPARISON
// ==================================================

app.post(
    "/api/compare",
    requireAuth,
    upload.fields([
        { name: "beforeImage", maxCount: 1 },
        { name: "afterImage", maxCount: 1 }
    ]),
    async (req, res) => {
        try {
            const clientKey = getClientKey(req);

            if (isOnCooldown(
                comparisonRequests,
                clientKey,
                COMPARISON_COOLDOWN
            )) {
                return res.status(429).json({
                    success: false,
                    message: "Please wait 15 seconds before comparing again."
                });
            }

            const beforeFile = req.files?.beforeImage?.[0];
            const afterFile = req.files?.afterImage?.[0];

            if (!beforeFile || !afterFile) {
                return res.status(400).json({
                    success: false,
                    message: "Please upload both before and after images."
                });
            }

            if (!checkGroqKey(res)) return;

            const beforeImage = await sharp(beforeFile.buffer)
                .rotate()
                .resize({
                    width: 1200,
                    height: 1200,
                    fit: "inside",
                    withoutEnlargement: true
                })
                .jpeg({ quality: 85 })
                .toBuffer();

            const afterImage = await sharp(afterFile.buffer)
                .rotate()
                .resize({
                    width: 1200,
                    height: 1200,
                    fit: "inside",
                    withoutEnlargement: true
                })
                .jpeg({ quality: 85 })
                .toBuffer();

            const prompt = `
You are INSPECTRA AI, a visual product quality comparison assistant.

IMAGE 1: BEFORE
IMAGE 2: AFTER

Compare the visible product condition.

Analyze:
1. Product identification.
2. Overall visible changes.
3. New defects in the after image.
4. Defects that appear resolved.
5. Defects that appear persistent.
6. Important visual observations.
7. Recommended next action.

RULES:
- Compare only visible evidence.
- Do not invent defects or improvements.
- Lighting, shadows and camera angles may affect appearance.
- If a defect is not clearly visible in both images, do not claim it is resolved.
- Use "Not assessable" when comparison is unreliable.
- Do not claim product safety based only on appearance.

Return ONLY valid JSON:

{
    "product": "Product name",
    "overallChange": "Description of visible changes",
    "newDefects": [],
    "resolvedDefects": [],
    "persistentDefects": [],
    "observations": [],
    "recommendation": "Recommended next action",
    "confidence": "High or Medium or Low",
    "humanReviewRequired": true
}

Return JSON only. No Markdown.
`;

            const rawText = await generateGroqResponse([
                {
                    role: "user",
                    content: [
                        { type: "text", text: prompt },
                        { type: "text", text: "BEFORE PRODUCT IMAGE:" },
                        {
                            type: "image_url",
                            image_url: {
                                url: `data:image/jpeg;base64,${beforeImage.toString("base64")}`
                            }
                        },
                        { type: "text", text: "AFTER PRODUCT IMAGE:" },
                        {
                            type: "image_url",
                            image_url: {
                                url: `data:image/jpeg;base64,${afterImage.toString("base64")}`
                            }
                        }
                    ]
                }
            ], true);

            let result;

            try {
                result = JSON.parse(cleanAIResponse(rawText));
            } catch (error) {
                console.error("Comparison JSON error:", rawText);
                throw new Error("AI returned an invalid comparison report.");
            }

            const comparison = {
                product: String(result.product || "Unknown product"),
                overallChange: String(result.overallChange || "Not available"),
                newDefects: Array.isArray(result.newDefects)
                    ? result.newDefects.map(String)
                    : [],
                resolvedDefects: Array.isArray(result.resolvedDefects)
                    ? result.resolvedDefects.map(String)
                    : [],
                persistentDefects: Array.isArray(result.persistentDefects)
                    ? result.persistentDefects.map(String)
                    : [],
                observations: Array.isArray(result.observations)
                    ? result.observations.map(String)
                    : [],
                recommendation: String(
                    result.recommendation || "Manual inspection recommended."
                ),
                confidence: ["High", "Medium", "Low"].includes(result.confidence)
                    ? result.confidence
                    : "Low",
                humanReviewRequired: result.humanReviewRequired !== false
            };

            return res.json({
                success: true,
                comparison
            });

        } catch (error) {
            console.error("Comparison error:", error);
            return sendGroqError(res, error, "Image comparison failed.");
        }
    }
);

// ==================================================
// AI QUALITY INSIGHTS
// ==================================================

app.post("/api/insights", requireAuth, async (req, res) => {
    try {
        const clientKey = getClientKey(req);

        if (isOnCooldown(
            insightsRequests,
            clientKey,
            INSIGHTS_COOLDOWN
        )) {
            return res.status(429).json({
                success: false,
                message: "Please wait before requesting insights again."
            });
        }

        if (!checkGroqKey(res)) return;

        const result = await pool.query(
            `SELECT product, condition, severity, defect_category, defects
             FROM inspections
             WHERE user_id = $1
             ORDER BY created_at DESC
             LIMIT 50`,
            [req.user.id]
        );

        if (result.rows.length === 0) {
            return res.status(400).json({
                success: false,
                message: "There is not enough inspection history to analyze."
            });
        }

        const safeHistory = result.rows.map(item => ({
            product: item.product,
            condition: item.condition,
            severity: item.severity,
            defectCategory: item.defect_category,
            defects: item.defects || []
        }));

        const prompt = `
You are INSPECTRA AI's quality analytics assistant.

Analyze the following product inspection history.

Identify:
1. Overall quality performance.
2. Commonly detected defects.
3. Repeated defect categories.
4. Possible quality improvement areas.
5. Practical recommendations.

Inspection history:
${JSON.stringify(safeHistory, null, 2)}

Return a clear, concise report using headings and bullet points.
Do not invent statistics that cannot be calculated.
`;

        const insights = await generateGroqResponse([
            {
                role: "user",
                content: prompt
            }
        ]);

        return res.json({
            success: true,
            insights
        });

    } catch (error) {
        console.error("Insights error:", error);
        return sendGroqError(res, error, "Unable to generate insights.");
    }
});

// -------------------- ERROR HANDLER --------------------

app.use((error, req, res, next) => {
    console.error("Server error:", error);

    if (error instanceof multer.MulterError) {
        let message = error.message;

        if (error.code === "LIMIT_FILE_SIZE") {
            message = req.path === "/api/profile/photo"
                ? "Profile photo must be smaller than 5 MB."
                : "Image must be smaller than 10 MB.";
        }

        return res.status(400).json({
            success: false,
            message
        });
    }

    return res.status(400).json({
        success: false,
        message: error.message || "Something went wrong."
    });
});

// -------------------- START SERVER --------------------

async function startServer() {
    try {
        await initializeDatabase();

        app.listen(PORT, () => {
            console.log(`INSPECTRA AI running at http://localhost:${PORT}`);
            console.log("AI Provider: Groq");
            console.log(`AI Model: ${MODEL}`);
            console.log(`Daily inspection limit: ${DAILY_INSPECTION_LIMIT}`);
        });

    } catch (error) {
        console.error("Unable to start INSPECTRA AI:", error);
        process.exit(1);
    }
}

startServer();