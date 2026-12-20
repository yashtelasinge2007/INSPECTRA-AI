
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const sharp = require("sharp");
const Groq = require("groq-sdk");

const app = express();
const PORT = process.env.PORT || 3000;

// -------------------- GROQ AI SETUP --------------------

const groq = new Groq({
    apiKey: process.env.GROQ_API_KEY
});

const MODEL = "qwen/qwen3.8-27b";

// -------------------- FOLDERS --------------------

const uploadsDir = path.join(__dirname, "uploads");

if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

// -------------------- MIDDLEWARE --------------------

app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use("/uploads", express.static(uploadsDir));

// -------------------- REQUEST COOLDOWNS --------------------

const inspectionRequests = new Map();
const insightsRequests = new Map();
const comparisonRequests = new Map();

const INSPECTION_COOLDOWN = 15000;
const INSIGHTS_COOLDOWN = 15000;
const COMPARISON_COOLDOWN = 15000;

// -------------------- IMAGE UPLOAD --------------------

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 10 * 1024 * 1024
    },
    fileFilter: (req, file, cb) => {
        if (file.mimetype && file.mimetype.startsWith("image/")) {
            cb(null, true);
        } else {
            cb(new Error("Please upload a valid image file."));
        }
    }
});

// -------------------- HELPER FUNCTIONS --------------------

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
            message: "Groq API key is missing. Please check your .env file."
        });

        return false;
    }

    return true;
}

// -------------------- GROQ AI REQUEST --------------------

async function generateGroqResponse(messages, jsonMode = false) {

    const request = {
        model: MODEL,
        messages,
        temperature: 0.2,
        max_completion_tokens: 4096
    };

    if (jsonMode) {
        request.response_format = {
            type: "json_object"
        };
    }

    const response = await groq.chat.completions.create(request);

    const result = response.choices?.[0]?.message?.content;

    if (!result || !result.trim()) {
        throw new Error("Groq returned an empty AI response.");
    }

    return result;
}

// -------------------- GROQ ERROR HANDLER --------------------

function sendGroqError(res, error, defaultMessage) {

    const status = error.status || error.statusCode;

    console.error("Groq API error:", {
        status,
        message: error.message
    });

    if (status === 401) {
        return res.status(401).json({
            success: false,
            message: "Groq API authentication failed. Please check your API key."
        });
    }

    if (status === 403) {
        return res.status(403).json({
            success: false,
            message: "Groq API access denied. Check your account and model access."
        });
    }

    if (status === 429) {
        return res.status(429).json({
            success: false,
            message: "Groq API rate limit reached. Please wait before trying again."
        });
    }

    if (status === 400) {
        return res.status(400).json({
            success: false,
            message: "Groq could not process this request. Please try another image."
        });
    }

    if (status >= 500) {
        return res.status(503).json({
            success: false,
            message: "Groq AI is temporarily unavailable. Please try again later."
        });
    }

    return res.status(500).json({
        success: false,
        message: error.message || defaultMessage
    });
}

// -------------------- NORMALIZE INSPECTION --------------------

function normalizeInspection(result) {

    const validConditions = ["Pass", "Fail", "Review"];
    const validSeverities = ["Minor", "Major", "Critical", "None"];

    const condition = validConditions.includes(result.condition)
        ? result.condition
        : "Review";

    const severity = validSeverities.includes(result.severity)
        ? result.severity
        : "None";

    const defectLocations = Array.isArray(result.defectLocations)
        ? result.defectLocations
            .filter(item => {

                if (!item || !Array.isArray(item.box_2d)) {
                    return false;
                }

                if (item.box_2d.length !== 4) {
                    return false;
                }

                const box = item.box_2d;

                return box.every(
                    value =>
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

    return {
        product: String(result.product || "Unknown product"),

        condition,

        severity,

        defectCategory: String(
            result.defectCategory || "General"
        ),

        defects: Array.isArray(result.defects)
            ? result.defects.map(item => String(item))
            : [],

        defectLocations,

        explanation: String(
            result.explanation || "No explanation provided."
        ),

        recommendation: String(
            result.recommendation || "Manual inspection recommended."
        ),

        confidence: ["High", "Medium", "Low"].includes(result.confidence)
            ? result.confidence
            : "Low",

        humanReviewRequired:
            condition === "Review" ||
            result.humanReviewRequired === true
    };
}

// -------------------- HOME ROUTE --------------------

app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "index.html"));
});

// -------------------- HEALTH CHECK --------------------

app.get("/api/health", (req, res) => {
    res.json({
        success: true,
        message: "INSPECTRA AI server is running.",
        aiProvider: "Groq",
        model: MODEL
    });
});

// -------------------- AI INSPECTION --------------------

app.post(
    "/api/inspect",
    upload.single("productImage"),
    async (req, res) => {

        try {

            const clientKey = getClientKey(req);

            if (
                isOnCooldown(
                    inspectionRequests,
                    clientKey,
                    INSPECTION_COOLDOWN
                )
            ) {
                return res.status(429).json({
                    success: false,
                    message: "Please wait 15 seconds before another inspection."
                });
            }

            if (!req.file) {
                return res.status(400).json({
                    success: false,
                    message: "Please upload a product image."
                });
            }

            if (!checkGroqKey(res)) {
                return;
            }

            const optimizedImage = await sharp(req.file.buffer)
                .rotate()
                .resize({
                    width: 1200,
                    height: 1200,
                    fit: "inside",
                    withoutEnlargement: true
                })
                .jpeg({ quality: 85 })
                .toBuffer();

            const base64Image = optimizedImage.toString("base64");

            const prompt = `
You are INSPECTRA AI, an AI-powered visual product quality inspection assistant.

Carefully inspect the uploaded product image.

Identify only defects that are visibly supported by the image.
Never invent defects or claim to detect hidden internal damage.

For every clearly visible defect, estimate its location using a bounding box.

IMPORTANT COORDINATE FORMAT:
- Use box_2d as [ymin, xmin, ymax, xmax].
- Coordinates must be integers between 0 and 1000.
- (0,0) represents the top-left corner.
- (1000,1000) represents the bottom-right corner.
- Boxes must surround the visible defect as closely as possible.
- Coordinates refer to the entire uploaded image.
- Do not create boxes for uncertain or invisible defects.

Return ONLY valid JSON in this exact structure:

{
  "product": "Product name",
  "condition": "Pass or Fail or Review",
  "severity": "None or Minor or Major or Critical",
  "defectCategory": "Surface or Structural or Manufacturing or Packaging or Contamination or General",
  "defects": ["Visible defect description"],
  "defectLocations": [
    {
      "label": "Crack",
      "box_2d": [200, 300, 450, 600],
      "confidence": "High"
    }
  ],
  "explanation": "Explain the visual inspection result.",
  "recommendation": "Suggest the next action.",
  "confidence": "High or Medium or Low",
  "humanReviewRequired": false
}

RULES:
1. Pass means no significant visible defect was identified.
2. Fail means a clear visible defect was identified.
3. Review means the image does not support a confident decision.
4. Critical severity is only for clearly serious visible defects.
5. If there are no visible defects, return empty defects and defectLocations arrays.
6. Every defect location must correspond to an actual visible defect.
7. Never invent coordinates.
8. If a defect is visible but its location cannot be estimated reliably,
   describe it in defects but leave its location out.
9. If uncertain, set humanReviewRequired to true.
10. Never claim image inspection verifies electrical, mechanical,
    chemical, thermal, or internal safety.
11. Return JSON only. Do not use Markdown.
`;

            const rawText = await generateGroqResponse(
                [
                    {
                        role: "user",
                        content: [
                            {
                                type: "text",
                                text: prompt
                            },
                            {
                                type: "image_url",
                                image_url: {
                                    url: `data:image/jpeg;base64,${base64Image}`
                                }
                            }
                        ]
                    }
                ],
                true
            );

            let result;

            try {
                result = JSON.parse(cleanAIResponse(rawText));
            } catch (error) {
                console.error("AI JSON parsing error:", rawText);

                throw new Error(
                    "AI returned an invalid result. Please try another image."
                );
            }

            const inspection = normalizeInspection(result);

            const imageFilename = `${crypto.randomUUID()}.jpg`;

            await fs.promises.writeFile(
                path.join(uploadsDir, imageFilename),
                optimizedImage
            );

            const imageUrl = `/uploads/${imageFilename}`;

            return res.json({
                success: true,
                inspection,
                imageUrl
            });

        } catch (error) {

            console.error("Inspection error:", error);

            return sendGroqError(
                res,
                error,
                "Inspection failed."
            );
        }
    }
);

// -------------------- BEFORE & AFTER COMPARISON --------------------

app.post(
    "/api/compare",
    upload.fields([
        { name: "beforeImage", maxCount: 1 },
        { name: "afterImage", maxCount: 1 }
    ]),
    async (req, res) => {

        try {

            const clientKey = getClientKey(req);

            if (
                isOnCooldown(
                    comparisonRequests,
                    clientKey,
                    COMPARISON_COOLDOWN
                )
            ) {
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

            if (!checkGroqKey(res)) {
                return;
            }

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

            const beforeBase64 = beforeImage.toString("base64");
            const afterBase64 = afterImage.toString("base64");

            const prompt = `
You are INSPECTRA AI, a visual product quality comparison assistant.

You will receive TWO images of a product.

IMAGE 1: BEFORE
IMAGE 2: AFTER

Compare the visible product condition in both images.

Analyze:
1. Product identification.
2. Overall visible changes.
3. New defects visible in the after image.
4. Defects that appear resolved.
5. Defects that appear to persist.
6. Important visual observations.
7. Recommended next action.

IMPORTANT RULES:
- Compare only evidence visible in the images.
- Do not invent defects or improvements.
- Do not assume both images show the same viewing angle.
- Lighting, shadows, distance and camera angle may affect appearance.
- If a defect is not clearly visible in both images, do not claim it is resolved.
- Use "Not assessable" when a comparison cannot be made reliably.
- Do not claim that a product is safe based only on its appearance.
- Human verification is recommended for uncertain findings.

Return ONLY valid JSON in this structure:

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

If there are no new, resolved or persistent defects,
return empty arrays for those fields.

If the images are not sufficiently comparable,
explain this in overallChange and observations.

Return JSON only. No Markdown.
`;

            const rawText = await generateGroqResponse(
                [
                    {
                        role: "user",
                        content: [
                            {
                                type: "text",
                                text: prompt
                            },
                            {
                                type: "text",
                                text: "BEFORE PRODUCT IMAGE:"
                            },
                            {
                                type: "image_url",
                                image_url: {
                                    url: `data:image/jpeg;base64,${beforeBase64}`
                                }
                            },
                            {
                                type: "text",
                                text: "AFTER PRODUCT IMAGE:"
                            },
                            {
                                type: "image_url",
                                image_url: {
                                    url: `data:image/jpeg;base64,${afterBase64}`
                                }
                            }
                        ]
                    }
                ],
                true
            );

            let result;

            try {
                result = JSON.parse(cleanAIResponse(rawText));
            } catch (error) {
                console.error("Comparison JSON error:", rawText);

                throw new Error(
                    "AI returned an invalid comparison report. Please try again."
                );
            }

            const comparison = {
                product: String(
                    result.product || "Unknown product"
                ),

                overallChange: String(
                    result.overallChange || "Not available"
                ),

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
                    result.recommendation ||
                    "Manual inspection recommended."
                ),

                confidence: ["High", "Medium", "Low"].includes(
                    result.confidence
                )
                    ? result.confidence
                    : "Low",

                humanReviewRequired:
                    result.humanReviewRequired !== false
            };

            return res.json({
                success: true,
                comparison
            });

        } catch (error) {

            console.error("Comparison error:", error);

            return sendGroqError(
                res,
                error,
                "Image comparison failed."
            );
        }
    }
);

// -------------------- DELETE INSPECTION IMAGE --------------------

app.delete("/api/inspection-image/:filename", async (req, res) => {

    try {

        const filename = req.params.filename;

        if (!/^[a-f0-9-]+\.jpg$/i.test(filename)) {
            return res.status(400).json({
                success: false,
                message: "Invalid image filename."
            });
        }

        const imagePath = path.join(uploadsDir, filename);

        try {
            await fs.promises.unlink(imagePath);
        } catch (error) {
            if (error.code !== "ENOENT") {
                throw error;
            }
        }

        return res.json({
            success: true,
            message: "Inspection image deleted successfully."
        });

    } catch (error) {

        console.error("Image deletion error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to delete inspection image."
        });
    }
});

// -------------------- AI QUALITY INSIGHTS --------------------

app.post("/api/insights", async (req, res) => {

    try {

        const clientKey = getClientKey(req);

        if (
            isOnCooldown(
                insightsRequests,
                clientKey,
                INSIGHTS_COOLDOWN
            )
        ) {
            return res.status(429).json({
                success: false,
                message: "Please wait before requesting insights again."
            });
        }

        if (!checkGroqKey(res)) {
            return;
        }

        const history = req.body.history;

        if (!Array.isArray(history) || history.length === 0) {
            return res.status(400).json({
                success: false,
                message: "There is not enough inspection history to analyze."
            });
        }

        const safeHistory = history.slice(-50).map(item => ({
            product: String(item.product || "Unknown"),
            condition: String(item.condition || "Review"),
            severity: String(item.severity || "None"),
            defectCategory: String(item.defectCategory || "General"),
            defects: Array.isArray(item.defects)
                ? item.defects.map(String)
                : []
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
Do not invent statistics that cannot be calculated from the provided data.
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

        return sendGroqError(
            res,
            error,
            "Unable to generate insights."
        );
    }
});

// -------------------- ERROR HANDLER --------------------

app.use((error, req, res, next) => {

    console.error("Server error:", error);

    if (error instanceof multer.MulterError) {
        return res.status(400).json({
            success: false,
            message: error.code === "LIMIT_FILE_SIZE"
                ? "Image must be smaller than 10 MB."
                : error.message
        });
    }

    return res.status(400).json({
        success: false,
        message: error.message || "Something went wrong."
    });
});

// -------------------- START SERVER --------------------

app.listen(PORT, () => {
    console.log(
        `INSPECTRA AI server running at http://localhost:${PORT}`
    );

    console.log(`AI Provider: Groq`);
    console.log(`AI Model: ${MODEL}`);
});
