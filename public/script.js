// ==========================================
// INSPECTRA AI - COMPLETE FRONTEND
// PostgreSQL Accounts + AI Inspection
// Profile Photo Upload + Preview + Delete
// ==========================================

const $ = id => document.getElementById(id);

const imageInput = $("imageInput");
const preview = $("preview");
const previewPlaceholder = $("previewPlaceholder");
const inspectBtn = $("inspectBtn");
const message = $("message");
const results = $("results");

const defectVisualSection = $("defectVisualSection");
const defectImage = $("defectImage");
const defectOverlay = $("defectOverlay");
const defectList = $("defectList");

const downloadReportBtn = $("downloadReportBtn");
const generateInsightsBtn = $("generateInsightsBtn");
const insightsResults = $("insightsResults");

const finalCondition = $("finalCondition");
const finalSeverity = $("finalSeverity");
const reviewNotes = $("reviewNotes");
const saveReviewBtn = $("saveReviewBtn");
const reviewMessage = $("reviewMessage");

const historyList = $("historyList");
const historySearch = $("historySearch");
const historyFilter = $("historyFilter");

const DAILY_INSPECTION_LIMIT = 10;

let selectedImage = null;
let previewURL = null;
let latestRecord = null;
let latestInspection = null;
let inspectionHistory = [];
let currentUser = null;

let beforeImageFile = null;
let afterImageFile = null;
let beforePreviewURL = null;
let afterPreviewURL = null;

let inspectionUsageDisplay = null;

// Profile photo state
let profilePhotoFile = null;
let profilePhotoPreviewURL = null;

// ==========================================
// API HELPER
// ==========================================

async function api(url, options = {}) {
    const response = await fetch(url, {
        credentials: "same-origin",
        ...options,
        headers: {
            ...(options.headers || {})
        }
    });

    let data = {};

    try {
        data = await response.json();
    } catch {
        data = {};
    }

    if (!response.ok || data.success === false) {
        throw new Error(data.message || `Request failed (${response.status}).`);
    }

    return data;
}

function jsonOptions(method, body) {
    return {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    };
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

function showMessage(text, color = "") {
    if (!message) return;
    message.textContent = text;
    if (color) message.style.color = color;
}

function getDefects(inspection) {
    return Array.isArray(inspection?.defects)
        ? inspection.defects
        : [];
}

function getDefectCategory(inspection) {
    return inspection?.defectCategory ||
        inspection?.defect_category ||
        "General";
}

function imageURL(url) {
    if (!url) return "";
    return new URL(url, window.location.origin).href;
}

// ==========================================
// THEME
// ==========================================

function applyTheme(theme) {
    const dark = theme !== "light";

    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.body.classList.toggle("light-mode", !dark);

    let style = $("inspectraThemeStyle");

    if (!style) {
        style = document.createElement("style");
        style.id = "inspectraThemeStyle";
        document.head.appendChild(style);
    }

    style.textContent = `
        body.light-mode {
            background: #f3f6fb !important;
            color: #172033 !important;
        }
        body.light-mode .sidebar,
        body.light-mode .settings-card,
        body.light-mode .profile-card,
        body.light-mode .stat-card,
        body.light-mode .dashboard-card,
        body.light-mode .history-item,
        body.light-mode .chart-card,
        body.light-mode .inspection-card,
        body.light-mode .content-card {
            background: #ffffff !important;
            color: #172033 !important;
        }
        body.light-mode input,
        body.light-mode select,
        body.light-mode textarea {
            background: #ffffff !important;
            color: #172033 !important;
            border-color: #ccd5e2 !important;
        }
        body.light-mode .page-section {
            color: #172033;
        }
    `;

    localStorage.setItem("inspectraTheme", dark ? "dark" : "light");

    const themeButton = $("themeToggle");
    if (themeButton) {
        themeButton.textContent = dark ? "Switch to Light Mode" : "Switch to Dark Mode";
    }
}

applyTheme(localStorage.getItem("inspectraTheme") || "dark");

// ==========================================
// LOGIN / SIGNUP SCREEN
// ==========================================

function createAuthScreen() {
    if ($("inspectraAuthScreen")) return;

    const overlay = document.createElement("div");
    overlay.id = "inspectraAuthScreen";

    overlay.innerHTML = `
        <style>
            #inspectraAuthScreen {
                position:fixed; inset:0; z-index:99999;
                display:flex; align-items:center; justify-content:center;
                padding:20px; background:#07111f;
                font-family:Arial,sans-serif; color:#f5f8ff;
                overflow-y:auto;
            }
            #inspectraAuthScreen .auth-card {
                width:100%; max-width:430px; padding:30px;
                border:1px solid rgba(32,201,151,.3);
                border-radius:18px; background:#101e30;
                box-shadow:0 20px 70px rgba(0,0,0,.4);
            }
            #inspectraAuthScreen h1 {
                text-align:center; color:#20c997;
                margin:0 0 8px;
            }
            #inspectraAuthScreen p {
                text-align:center; color:#b8c5d6;
                margin-bottom:22px;
            }
            #inspectraAuthScreen input {
                width:100%; box-sizing:border-box;
                padding:13px; margin:7px 0 13px;
                border:1px solid #40536a; border-radius:8px;
                background:#07111f; color:white;
            }
            #inspectraAuthScreen label {
                font-size:13px; color:#d7e0ed;
            }
            #inspectraAuthScreen button {
                width:100%; padding:13px; margin-top:10px;
                border:0; border-radius:8px;
                background:#20c997; color:#061522;
                font-weight:bold; cursor:pointer;
            }
            #inspectraAuthScreen .auth-switch {
                background:transparent; color:#20c997;
                border:1px solid #20c997;
            }
            #inspectraAuthScreen .auth-error {
                color:#ff7777; text-align:center;
                font-size:13px; min-height:20px;
            }
        </style>

        <div class="auth-card">
            <h1>INSPECTRA AI</h1>
            <p>AI Quality Intelligence Platform</p>

            <div id="authFormArea"></div>
            <div class="auth-error" id="authError"></div>
        </div>
    `;

    document.body.appendChild(overlay);
    showAuthForm("login");
}

function showAuthForm(mode) {
    const area = $("authFormArea");
    if (!area) return;

    const signup = mode === "signup";

    area.innerHTML = `
        <h2 style="text-align:center">
            ${signup ? "Create Your Account" : "Welcome Back"}
        </h2>

        ${signup ? `
            <label>Full Name</label>
            <input id="authName" maxlength="100" placeholder="Your name" required>
        ` : ""}

        <label>Email Address</label>
        <input id="authEmail" type="email" maxlength="255"
            placeholder="you@example.com" required>

        <label>Password</label>
        <input id="authPassword" type="password"
            placeholder="At least 8 characters" required>

        <button id="authSubmit">
            ${signup ? "Create Account" : "Login"}
        </button>

        <button class="auth-switch" id="authSwitch">
            ${signup ? "Already have an account? Login" : "Create a new account"}
        </button>
    `;

    $("authError").textContent = "";

    $("authSwitch").addEventListener("click", () => {
        showAuthForm(signup ? "login" : "signup");
    });

    $("authSubmit").addEventListener("click", async () => {
        const name = $("authName")?.value.trim() || "";
        const email = $("authEmail").value.trim();
        const password = $("authPassword").value;

        if (!email || !password || (signup && name.length < 2)) {
            $("authError").textContent = "Please complete all required fields.";
            return;
        }

        const button = $("authSubmit");
        button.disabled = true;
        button.textContent = "Please wait...";

        try {
            const data = await api(
                signup ? "/api/auth/signup" : "/api/auth/login",
                jsonOptions("POST", { name, email, password })
            );

            currentUser = data.user;
            await enterApplication();

        } catch (error) {
            $("authError").textContent = error.message;
            button.disabled = false;
            button.textContent = signup ? "Create Account" : "Login";
        }
    });
}

function showAuthScreen() {
    createAuthScreen();
    $("inspectraAuthScreen").style.display = "flex";
}

function hideAuthScreen() {
    const screen = $("inspectraAuthScreen");
    if (screen) screen.style.display = "none";
}

// ==========================================
// PROFILE PHOTO FUNCTIONS
// ==========================================

function getProfileInitial() {
    return (currentUser?.name || "U").trim().charAt(0).toUpperCase() || "U";
}

function updateProfileAvatar(photoURL = null) {
    const image = $("profilePhotoImage");
    const initials = $("profileAvatarInitials");

    if (!image || !initials) return;

    if (photoURL) {
        image.src = photoURL;
        image.style.display = "block";
        initials.style.display = "none";

        image.onerror = () => {
            image.style.display = "none";
            initials.style.display = "grid";
        };
    } else {
        image.removeAttribute("src");
        image.style.display = "none";
        initials.style.display = "grid";
    }
}

function resetProfilePhotoPreview() {
    if (profilePhotoPreviewURL) {
        URL.revokeObjectURL(profilePhotoPreviewURL);
        profilePhotoPreviewURL = null;
    }

    profilePhotoFile = null;

    const input = $("profilePhotoInput");
    if (input) input.value = "";

    const uploadButton = $("uploadProfilePhotoBtn");
    if (uploadButton) uploadButton.disabled = true;

    const messageElement = $("profilePhotoMessage");
    if (messageElement) messageElement.textContent = "";
}

function handleProfilePhotoSelection(file) {
    const messageElement = $("profilePhotoMessage");
    const uploadButton = $("uploadProfilePhotoBtn");

    if (!file) return;

    const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp"
    ];

    if (!allowedTypes.includes(file.type)) {
        messageElement.textContent = "Choose a JPG, PNG or WebP image.";
        messageElement.style.color = "#ff6464";
        $("profilePhotoInput").value = "";
        return;
    }

    if (file.size > 5 * 1024 * 1024) {
        messageElement.textContent = "Profile photo must be smaller than 5 MB.";
        messageElement.style.color = "#ff6464";
        $("profilePhotoInput").value = "";
        return;
    }

    if (profilePhotoPreviewURL) {
        URL.revokeObjectURL(profilePhotoPreviewURL);
    }

    profilePhotoFile = file;
    profilePhotoPreviewURL = URL.createObjectURL(file);

    updateProfileAvatar(profilePhotoPreviewURL);

    uploadButton.disabled = false;

    messageElement.textContent = "Preview ready. Select Upload Photo to save it.";
    messageElement.style.color = "#20c997";
}

async function uploadProfilePhoto() {
    if (!profilePhotoFile) {
        $("profilePhotoMessage").textContent = "Choose a photo first.";
        return;
    }

    const button = $("uploadProfilePhotoBtn");
    const messageElement = $("profilePhotoMessage");

    const formData = new FormData();
    formData.append("profilePhoto", profilePhotoFile);

    button.disabled = true;
    button.textContent = "Uploading...";

    try {
        const response = await fetch("/api/profile/photo", {
            method: "POST",
            credentials: "same-origin",
            body: formData
        });

        let data = {};

        try {
            data = await response.json();
        } catch {
            data = {};
        }

        if (!response.ok || data.success === false) {
            throw new Error(data.message || "Profile photo upload failed.");
        }

        resetProfilePhotoPreview();

        updateProfileAvatar(`/api/profile/photo?t=${Date.now()}`);

        messageElement.textContent = "Profile photo saved successfully.";
        messageElement.style.color = "#20c997";

    } catch (error) {
        messageElement.textContent = error.message;
        messageElement.style.color = "#ff6464";
        button.disabled = false;

    } finally {
        button.textContent = "Upload Photo";
    }
}

async function deleteProfilePhoto() {
    const button = $("deleteProfilePhotoBtn");
    const messageElement = $("profilePhotoMessage");

    if (!confirm("Remove your profile photo?")) return;

    button.disabled = true;

    try {
        await api("/api/profile/photo", {
            method: "DELETE"
        });

        resetProfilePhotoPreview();
        updateProfileAvatar(null);

        messageElement.textContent = "Profile photo removed. Your initials are displayed.";
        messageElement.style.color = "#20c997";

    } catch (error) {
        messageElement.textContent = error.message;
        messageElement.style.color = "#ff6464";

    } finally {
        button.disabled = false;
    }
}

function loadProfilePhoto() {
    updateProfileAvatar(`/api/profile/photo?t=${Date.now()}`);
}

// ==========================================
// PROFILE AND SETTINGS UI
// ==========================================

function renderProfile() {
    const page = $("profile");
    if (!page || !currentUser) return;

    resetProfilePhotoPreview();

    page.innerHTML = `
        <div class="section-heading">
            <h1>My Profile</h1>
            <p>Manage your personal INSPECTRA AI account.</p>
        </div>

        <div class="profile-card" style="padding:22px">

            <div style="
                display:flex;
                flex-direction:column;
                align-items:center;
                text-align:center;
                gap:12px;
                margin-bottom:24px;
            ">
                <div style="
                    width:110px;
                    height:110px;
                    border-radius:50%;
                    overflow:hidden;
                    position:relative;
                    display:grid;
                    place-items:center;
                    background:#20c997;
                    border:3px solid #20c997;
                ">
                    <div id="profileAvatarInitials" style="
                        width:100%;
                        height:100%;
                        display:grid;
                        place-items:center;
                        background:#20c997;
                        color:#07111f;
                        font-size:42px;
                        font-weight:bold;
                    ">
                        ${escapeHTML(getProfileInitial())}
                    </div>

                    <img id="profilePhotoImage"
                        alt="Profile photo"
                        style="
                            width:100%;
                            height:100%;
                            object-fit:cover;
                            position:absolute;
                            inset:0;
                            display:none;
                        ">
                </div>

                <div>
                    <h2 style="margin:5px 0">${escapeHTML(currentUser.name)}</h2>
                    <p style="margin:5px 0">${escapeHTML(currentUser.email)}</p>
                </div>
            </div>

            <div style="
                padding:18px;
                border:1px solid rgba(32,201,151,.3);
                border-radius:12px;
                margin-bottom:22px;
            ">
                <h3>Profile Photo</h3>
                <p>Upload a JPG, PNG or WebP image. Maximum size: 5 MB.</p>

                <input
                    id="profilePhotoInput"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    style="display:block;width:100%;margin:12px 0"
                >

                <div style="display:flex;gap:10px;flex-wrap:wrap">
                    <button id="uploadProfilePhotoBtn" disabled>
                        Upload Photo
                    </button>

                    <button id="deleteProfilePhotoBtn"
                        style="background:#d9534f;color:white">
                        Remove Photo
                    </button>
                </div>

                <p id="profilePhotoMessage" style="margin-top:12px"></p>
            </div>

            <hr>

            <h3>Personal Information</h3>

            <label>Full Name</label>
            <input id="profileName" value="${escapeHTML(currentUser.name)}">

            <label>Organization / Company</label>
            <input id="profileOrganization"
                value="${escapeHTML(currentUser.organization || "")}">

            <label>Job Role</label>
            <select id="profileRole">
                ${["Student","Inspector","Manager","Engineer","Administrator","Other"]
                    .map(role => `<option ${currentUser.job_role === role ? "selected" : ""}>${role}</option>`)
                    .join("")}
            </select>

            <button id="saveProfileBtn">Save Profile</button>
            <p id="profileMessage"></p>
        </div>

        <div class="settings-card" style="padding:22px;margin-top:20px">
            <h3>Change Password</h3>

            <label>Current Password</label>
            <input id="currentPassword" type="password">

            <label>New Password</label>
            <input id="newPassword" type="password">

            <button id="changePasswordBtn">Change Password</button>
            <p id="passwordMessage"></p>
        </div>

        <div class="settings-card" style="padding:22px;margin-top:20px">
            <h3>Account Security</h3>
            <p>Your account uses a password-protected session.</p>
            <button id="logoutBtn">Log Out</button>
        </div>

        <div class="settings-card" style="padding:22px;margin-top:20px">
            <h3>Delete Account</h3>
            <p>This permanently deletes your account and its inspection records.</p>
            <label>Confirm your password</label>
            <input id="deleteAccountPassword" type="password">
            <button id="deleteAccountBtn" style="background:#e05252;color:white">
                Permanently Delete Account
            </button>
            <p id="deleteAccountMessage"></p>
        </div>
    `;

    $("profilePhotoInput").addEventListener("change", event => {
        handleProfilePhotoSelection(event.target.files?.[0]);
    });

    $("uploadProfilePhotoBtn").addEventListener("click", uploadProfilePhoto);
    $("deleteProfilePhotoBtn").addEventListener("click", deleteProfilePhoto);

    $("saveProfileBtn").addEventListener("click", saveProfile);
    $("changePasswordBtn").addEventListener("click", changePassword);
    $("logoutBtn").addEventListener("click", logout);
    $("deleteAccountBtn").addEventListener("click", deleteAccount);

    loadProfilePhoto();
}

function renderSettings() {
    const page = $("settings");
    if (!page) return;

    page.innerHTML = `
        <div class="section-heading">
            <h1>Application Settings</h1>
            <p>Manage your preferences and privacy.</p>
        </div>

        <div class="settings-card" style="padding:22px">
            <h3>Appearance</h3>
            <p>Choose your preferred application theme.</p>
            <button id="themeToggle">Switch Theme</button>

            <hr>

            <h3>Privacy</h3>
            <p>
                Your inspection history is associated with your account.
                Other logged-in users cannot access your records through
                the application's account-specific history routes.
            </p>
            <p>
                Your account information and inspection records are stored
                on the application's server and PostgreSQL database.
            </p>

            <hr>

            <h3>Inspection History</h3>
            <p>Delete all inspection records belonging to your account.</p>
            <button id="clearHistoryBtn" style="background:#d9534f;color:white">
                Clear My Inspection History
            </button>
            <p id="settingsMessage"></p>

            <hr>

            <h3>AI Inspection Disclaimer</h3>
            <p>
                AI results are preliminary visual assessments.
                Human verification is recommended before final quality
                or safety decisions.
            </p>
        </div>
    `;

    $("themeToggle").addEventListener("click", () => {
        const current = localStorage.getItem("inspectraTheme") || "dark";
        applyTheme(current === "dark" ? "light" : "dark");
    });

    $("clearHistoryBtn").addEventListener("click", clearAllHistory);
}

// ==========================================
// PROFILE ACTIONS
// ==========================================

async function saveProfile() {
    const messageElement = $("profileMessage");

    try {
        const data = await api("/api/profile", jsonOptions("PATCH", {
            name: $("profileName").value.trim(),
            organization: $("profileOrganization").value.trim(),
            job_role: $("profileRole").value
        }));

        currentUser = data.user;
        renderProfile();

        const updatedMessage = $("profileMessage");
        if (updatedMessage) {
            updatedMessage.textContent = "Profile updated successfully.";
        }

    } catch (error) {
        messageElement.textContent = error.message;
    }
}

async function changePassword() {
    const messageElement = $("passwordMessage");

    try {
        await api("/api/profile/change-password", jsonOptions("POST", {
            currentPassword: $("currentPassword").value,
            newPassword: $("newPassword").value
        }));

        alert("Password changed. Please log in again.");
        await logout();

    } catch (error) {
        messageElement.textContent = error.message;
    }
}

async function logout() {
    try {
        await api("/api/auth/logout", { method: "POST" });
    } catch (error) {
        console.warn("Logout request:", error.message);
    }

    currentUser = null;
    inspectionHistory = [];
    latestRecord = null;
    latestInspection = null;

    resetProfilePhotoPreview();

    showAuthScreen();
    showAuthForm("login");
}

async function deleteAccount() {
    const password = $("deleteAccountPassword").value;

    if (!password) {
        $("deleteAccountMessage").textContent = "Enter your password.";
        return;
    }

    if (!confirm("Permanently delete your account and all inspection records? This cannot be undone.")) {
        return;
    }

    try {
        await api("/api/profile/account", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password })
        });

        currentUser = null;
        inspectionHistory = [];
        resetProfilePhotoPreview();

        alert("Your account has been deleted.");
        showAuthScreen();
        showAuthForm("signup");

    } catch (error) {
        $("deleteAccountMessage").textContent = error.message;
    }
}

async function clearAllHistory() {
    if (!confirm("Delete all inspection records from your account?")) return;

    try {
        await api("/api/history", { method: "DELETE" });

        inspectionHistory = [];
        latestRecord = null;
        latestInspection = null;

        renderHistory();
        updateDashboard();
        updateAnalytics();

        $("settingsMessage").textContent = "Your inspection history has been cleared.";

    } catch (error) {
        $("settingsMessage").textContent = error.message;
    }
}

// ==========================================
// LOAD ACCOUNT AND HISTORY
// ==========================================

function normalizeHistoryRecord(item) {
    return {
        ...item,
        defect_category: item.defectCategory || item.defect_category || "General",
        defects_found: Array.isArray(item.defects) && item.defects.length > 0,
        image_url: item.image_url || item.imageUrl || "",
        reviewNotes: item.reviewNotes || item.review_notes || "",
        createdAt: item.createdAt || item.date,
        inspection: item.inspection || item
    };
}

async function loadHistory() {
    const data = await api("/api/history");
    inspectionHistory = (data.history || []).map(normalizeHistoryRecord);
}

async function enterApplication() {
    hideAuthScreen();

    try {
        await loadHistory();
    } catch (error) {
        console.error("History loading error:", error);
        showAuthScreen();
        $("authError").textContent = error.message;
        return;
    }

    renderProfile();
    renderSettings();
    renderHistory();
    updateDashboard();
    updateAnalytics();

    console.log("INSPECTRA AI account connected.");
}

async function initializeAuth() {
    createAuthScreen();

    try {
        const data = await api("/api/auth/me");
        currentUser = data.user;
        await enterApplication();
    } catch {
        showAuthScreen();
        showAuthForm("login");
    }
}

// ==========================================
// DAILY AI USAGE DISPLAY
// ==========================================

function createInspectionUsageDisplay() {
    if (inspectionUsageDisplay) return;

    inspectionUsageDisplay = document.createElement("div");
    inspectionUsageDisplay.id = "inspectionUsageDisplay";

    inspectionUsageDisplay.style.cssText = `
        margin:15px 0;padding:16px;
        border:1px solid rgba(32,201,151,.35);
        border-radius:12px;background:rgba(32,201,151,.06);
        width:100%;box-sizing:border-box;
    `;

    inspectionUsageDisplay.innerHTML = `
        <strong>AI Inspection Usage</strong>
        <p><strong id="usageRemaining">--</strong> / 10 remaining today</p>
        <div style="height:8px;background:#5554;border-radius:20px;overflow:hidden">
            <div id="usageProgress" style="height:100%;width:100%;background:#20c997"></div>
        </div>
        <p id="usageDescription">Complete an inspection to view your remaining allowance.</p>
    `;

    if (inspectBtn?.parentElement) {
        inspectBtn.insertAdjacentElement("afterend", inspectionUsageDisplay);
    }
}

function updateInspectionUsage(usage) {
    createInspectionUsageDisplay();

    const remaining = Math.max(0, Math.min(10, Number(usage.remaining)));

    if (!Number.isFinite(remaining)) return;

    $("usageRemaining").textContent = remaining;
    $("usageProgress").style.width = (remaining * 10) + "%";
    $("usageProgress").style.background = remaining === 0 ? "#ff6464" : "#20c997";
    $("usageDescription").textContent = remaining === 0
        ? "Daily inspection limit reached. Try again after midnight UTC."
        : `${remaining} AI inspections remaining today.`;
}

// ==========================================
// IMAGE PREVIEW
// ==========================================

if (imageInput) {
    imageInput.addEventListener("change", function () {
        const file = this.files?.[0];
        if (!file) return;

        if (!file.type.startsWith("image/")) {
            showMessage("Please select a valid image.", "#ff6464");
            return;
        }

        if (file.size > 10 * 1024 * 1024) {
            showMessage("Image must be smaller than 10 MB.", "#ff6464");
            this.value = "";
            return;
        }

        selectedImage = file;

        if (previewURL) URL.revokeObjectURL(previewURL);
        previewURL = URL.createObjectURL(file);

        if (preview) {
            preview.src = previewURL;
            preview.style.display = "block";
        }

        if (previewPlaceholder) previewPlaceholder.style.display = "none";

        if (inspectBtn) inspectBtn.disabled = false;

        clearDefectVisual();
        showMessage("Image selected successfully!", "#20c997");
    });
}

// ==========================================
// DEFECT VISUALISATION
// ==========================================

function clearDefectVisual() {
    if (defectImage) {
        defectImage.onload = null;
        defectImage.onerror = null;
    }

    defectOverlay?.replaceChildren();

    if (defectList) defectList.textContent = "";

    if (defectVisualSection) {
        defectVisualSection.style.display = "none";
    }
}



function renderDefectVisual(inspection, url) {
    if (
        !defectVisualSection ||
        !defectImage ||
        !defectOverlay ||
        !defectList
    ) {
        return;
    }

    clearDefectVisual();

    if (!url) return;

    const locations = Array.isArray(inspection?.defectLocations)
        ? inspection.defectLocations
        : [];

    defectImage.style.display = "block";
    defectImage.style.width = "100%";
    defectImage.style.height = "auto";
    defectImage.style.maxHeight = "none";
    defectImage.style.objectFit = "contain";

    defectOverlay.style.background = "transparent";
    defectOverlay.style.fill = "none";
    defectOverlay.style.pointerEvents = "none";

    defectVisualSection.style.display = "block";
    defectOverlay.replaceChildren();

    const ns = "http://www.w3.org/2000/svg";
    let drawn = false;

    // Small downward correction: 1% of image height.
    const verticalCorrection = 0.01;

    const drawBoxes = () => {
        if (
            drawn ||
            !defectImage.naturalWidth ||
            !defectImage.naturalHeight
        ) {
            return;
        }

        drawn = true;

        const imageWidth = defectImage.naturalWidth;
        const imageHeight = defectImage.naturalHeight;

        defectOverlay.setAttribute(
            "viewBox",
            `0 0 ${imageWidth} ${imageHeight}`
        );

        defectOverlay.setAttribute("preserveAspectRatio", "none");
        defectOverlay.replaceChildren();

        if (!locations.length) {
            defectList.textContent =
                "No saved defect coordinates are available. Please review the image manually.";
            return;
        }

        let validCount = 0;

        locations.forEach((item, index) => {
            if (
                !Array.isArray(item?.box_2d) ||
                item.box_2d.length !== 4
            ) {
                return;
            }

            const values = item.box_2d.map(Number);

            if (!values.every(Number.isFinite)) return;

            const [ymin, xmin, ymax, xmax] = values;

            if (
                [ymin, xmin, ymax, xmax].some(
                    value => value < 0 || value > 1000
                )
            ) {
                return;
            }

            if (ymax <= ymin || xmax <= xmin) return;

            const x = (xmin / 1000) * imageWidth;
            const originalY = (ymin / 1000) * imageHeight;
            const right = (xmax / 1000) * imageWidth;
            const bottom = (ymax / 1000) * imageHeight;

            const height = bottom - originalY;

            // Move the entire rectangle slightly downward.
            const y = Math.min(
                originalY + imageHeight * verticalCorrection,
                imageHeight - height
            );

            const rect = document.createElementNS(ns, "rect");

            rect.setAttribute("x", x);
            rect.setAttribute("y", y);
            rect.setAttribute("width", right - x);
            rect.setAttribute("height", height);

            rect.style.setProperty("fill", "none", "important");
            rect.style.setProperty("fill-opacity", "0", "important");
            rect.style.setProperty("stroke", "#ff3030", "important");
            rect.style.setProperty("stroke-width", "4", "important");
            rect.style.setProperty("stroke-opacity", "1", "important");

            rect.setAttribute("class", "defect-box");
            defectOverlay.appendChild(rect);

            const label = document.createElementNS(ns, "text");

            label.setAttribute("x", x);
            label.setAttribute("y", Math.max(24, y - 10));

            label.style.setProperty("fill", "#ff3030", "important");
            label.style.setProperty("stroke", "none", "important");
            label.style.setProperty("font-size", "22px", "important");
            label.style.setProperty("font-weight", "bold", "important");

            label.setAttribute("class", "defect-label");
            label.textContent =
                `${validCount + 1}. ${item.label || "Defect"}`;

            defectOverlay.appendChild(label);

            const entry = document.createElement("div");
            entry.className = "defect-item";
            entry.textContent =
                `${validCount + 1}. ${item.label || "Defect"} — ${item.confidence || "Unknown"} confidence`;

            defectList.appendChild(entry);

            validCount++;
        });

        if (!validCount) {
            defectList.textContent =
                "The AI did not return valid defect coordinates. Please review the image manually.";
        }
    };

    defectImage.onload = drawBoxes;

    defectImage.onerror = () => {
        defectList.textContent =
            "The inspection image could not be loaded.";
    };

    defectImage.src = imageURL(url);

    if (defectImage.complete) {
        drawBoxes();
    }
}

// ==========================================
// DASHBOARD
// ==========================================

function updateDashboard() {
    const total = inspectionHistory.length;

    const passed = inspectionHistory.filter(
        x => x.condition === "Pass"
    ).length;

    const failed = inspectionHistory.filter(
        x => x.condition === "Fail"
    ).length;

    const pending = inspectionHistory.filter(
        x => !x.reviewed
    ).length;

    const defects = inspectionHistory.filter(
        x => x.defects_found || x.defects?.length
    ).length;

    if ($("total")) $("total").textContent = total;
    if ($("defects")) $("defects").textContent = defects;
    if ($("dashboardPassed")) $("dashboardPassed").textContent = passed;
    if ($("dashboardFailed")) $("dashboardFailed").textContent = failed;
    if ($("dashboardPending")) $("dashboardPending").textContent = pending;

    const recent = $("dashboardRecentActivity");

    if (!recent) return;

    if (!total) {
        recent.innerHTML =
            "<p>No inspections yet. Start your first AI inspection!</p>";
        return;
    }

    recent.innerHTML = inspectionHistory.slice(0, 5).map(item => `
        <div class="activity-item">
            <div>
                <strong>${escapeHTML(item.product)}</strong>
                <small>${escapeHTML(new Date(item.createdAt || item.date).toLocaleString())}</small>
            </div>
            <span>${escapeHTML(item.condition)}</span>
        </div>
    `).join("");
}

// ==========================================
// ANALYTICS
// ==========================================

function createAnalyticsChart(id, type, labels, values, title) {
    const canvas = $(id);

    if (!canvas || typeof Chart === "undefined") return;

    Chart.getChart(canvas)?.destroy();

    new Chart(canvas, {
        type,
        data: {
            labels,
            datasets: [{
                label: title,
                data: values,
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    display: type === "doughnut"
                }
            },
            scales: ["bar", "line"].includes(type)
                ? { y: { beginAtZero: true } }
                : {}
        }
    });
}

function updateAnalytics() {
    const total = inspectionHistory.length;

    const pass = inspectionHistory.filter(
        x => x.condition === "Pass"
    ).length;

    const fail = inspectionHistory.filter(
        x => x.condition === "Fail"
    ).length;

    const review = inspectionHistory.filter(
        x => x.condition === "Review"
    ).length;

    const score = total
        ? Math.round(pass / total * 100)
        : 0;

    if ($("qualityScore")) $("qualityScore").textContent = score + "%";
    if ($("passRate")) $("passRate").textContent = score + "%";

    if ($("failureRate")) {
        $("failureRate").textContent =
            (total ? Math.round(fail / total * 100) : 0) + "%";
    }

    if ($("reviewCount")) {
        $("reviewCount").textContent = review;
    }

    if (typeof Chart === "undefined") return;

    createAnalyticsChart(
        "resultChart",
        "doughnut",
        ["Pass", "Fail", "Review"],
        [pass, fail, review],
        "Inspection Results"
    );

    const severityLabels = [
        "Critical",
        "Major",
        "Minor",
        "None"
    ];

    createAnalyticsChart(
        "severityChart",
        "bar",
        severityLabels,
        severityLabels.map(s =>
            inspectionHistory.filter(x =>
                String(x.severity).toLowerCase() === s.toLowerCase()
            ).length
        ),
        "Defect Severity"
    );

    const products = [
        ...new Set(
            inspectionHistory.map(x => x.product || "Unknown")
        )
    ];

    createAnalyticsChart(
        "productChart",
        "bar",
        products,
        products.map(p => {
            const records = inspectionHistory.filter(
                x => x.product === p
            );

            return records.length
                ? Math.round(
                    records.filter(x => x.condition === "Pass").length /
                    records.length * 100
                )
                : 0;
        }),
        "Product Pass Rate (%)"
    );

    const months = {};

    inspectionHistory.forEach(x => {
        const date = new Date(x.createdAt || x.date);

        if (Number.isNaN(date.getTime())) return;

        const key = date.toLocaleString("en-US", {
            month: "short",
            year: "numeric"
        });

        months[key] = (months[key] || 0) + 1;
    });

    const monthLabels = Object.keys(months);

    createAnalyticsChart(
        "monthlyChart",
        "line",
        monthLabels,
        monthLabels.map(m => months[m]),
        "Monthly Inspections"
    );

    const categories = {};

    inspectionHistory.forEach(x => {
        if (x.defects_found || x.defects?.length) {
            const category = x.defect_category || "General";
            categories[category] = (categories[category] || 0) + 1;
        }
    });

    createAnalyticsChart(
        "defectChart",
        "doughnut",
        Object.keys(categories),
        Object.values(categories),
        "Defect Categories"
    );
}

// ==========================================
// HISTORY
// ==========================================

function renderHistory() {
    if (!historyList) return;

    const search = historySearch?.value.toLowerCase().trim() || "";
    const filter = historyFilter?.value || "All";

    const records = inspectionHistory.filter(item =>
        String(item.product || "").toLowerCase().includes(search) &&
        (filter === "All" || item.condition === filter)
    );

    if (!records.length) {
        historyList.innerHTML =
            "<p>No matching inspection records found.</p>";
        return;
    }

    historyList.innerHTML = records.map(item => `
        <div class="history-item">
            ${item.image_url ? `
                <img src="${escapeHTML(imageURL(item.image_url))}"
                    alt="Inspected product"
                    style="width:90px;height:75px;object-fit:cover;border-radius:8px">
            ` : ""}

            <div class="history-details">
                <h3>${escapeHTML(item.product)}</h3>
                <p>Condition: <strong>${escapeHTML(item.condition)}</strong></p>
                <p>Severity: ${escapeHTML(item.severity)}</p>
                <p>Category: ${escapeHTML(item.defect_category)}</p>
                <p>Date: ${escapeHTML(new Date(item.createdAt || item.date).toLocaleString())}</p>
                <p>${item.reviewed ? "Human reviewed" : "AI inspection"}</p>

                <button data-action="view" data-id="${escapeHTML(item.id)}">View Details</button>
                <button data-action="delete" data-id="${escapeHTML(item.id)}">Delete</button>
            </div>
        </div>
        <hr>
    `).join("");
}

historySearch?.addEventListener("input", renderHistory);
historyFilter?.addEventListener("change", renderHistory);

if (historyList) {
    historyList.addEventListener("click", async event => {
        const button = event.target.closest("button[data-action]");

        if (!button) return;

        const record = inspectionHistory.find(
            x => String(x.id) === String(button.dataset.id)
        );

        if (!record) return;

        if (button.dataset.action === "view") {
            latestRecord = record;
            latestInspection = record.inspection || record;

            if (typeof navigateToPage === "function") {
                navigateToPage("inspection");
            }

            renderDefectVisual(latestInspection, record.image_url);

            if (results) {
                results.innerHTML = `
                    <h2>Inspection Details</h2>
                    ${record.image_url ? `<img src="${escapeHTML(imageURL(record.image_url))}" style="max-width:100%;max-height:300px;border-radius:10px">` : ""}
                    <h3>${escapeHTML(record.product)}</h3>
                    <p>Condition: ${escapeHTML(record.condition)}</p>
                    <p>Severity: ${escapeHTML(record.severity)}</p>
                    <p>Category: ${escapeHTML(record.defect_category)}</p>
                    <p>Explanation: ${escapeHTML(record.explanation)}</p>
                    <p>Recommendation: ${escapeHTML(record.recommendation)}</p>
                    <p>Confidence: ${escapeHTML(record.confidence)}</p>
                    <h3>Defects</h3>
                    <ul>${(record.defects || []).map(d => `<li>${escapeHTML(d)}</li>`).join("")}</ul>
                `;

                results.style.display = "block";
            }

            if (finalCondition) finalCondition.value = record.condition;
            if (finalSeverity) finalSeverity.value = record.severity;
            if (reviewNotes) reviewNotes.value = record.reviewNotes || "";
            if (saveReviewBtn) saveReviewBtn.disabled = false;
            if (downloadReportBtn) downloadReportBtn.disabled = false;

            return;
        }

        if (button.dataset.action === "delete") {
            if (!confirm("Delete this inspection record and its stored image?")) return;

            button.disabled = true;

            try {
                await api(`/api/history/${encodeURIComponent(record.id)}`, {
                    method: "DELETE"
                });

                inspectionHistory = inspectionHistory.filter(
                    x => x.id !== record.id
                );

                if (latestRecord?.id === record.id) {
                    latestRecord = null;
                    latestInspection = null;
                    clearDefectVisual();
                }

                renderHistory();
                updateDashboard();
                updateAnalytics();

            } catch (error) {
                alert(error.message);
                button.disabled = false;
            }
        }
    });
}

// ==========================================
// DISPLAY INSPECTION RESULT
// ==========================================

function showInspectionResult(inspection, imageUrl, id) {
    latestInspection = inspection;

    const defects = getDefects(inspection);

    const record = {
        id,
        product: inspection.product || "Unknown product",
        condition: inspection.condition || "Review",
        severity: inspection.severity || "None",
        defect_category: getDefectCategory(inspection),
        defects_found: defects.length > 0,
        defects,
        explanation: inspection.explanation || "",
        recommendation: inspection.recommendation || "",
        confidence: inspection.confidence || "Low",
        humanReviewRequired: inspection.humanReviewRequired === true,
        date: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        image_url: imageUrl,
        reviewed: false,
        reviewNotes: "",
        inspection
    };

    latestRecord = record;

    inspectionHistory.unshift(record);
    inspectionHistory = inspectionHistory.slice(0, 50);

    if (finalCondition) finalCondition.value = record.condition;
    if (finalSeverity) finalSeverity.value = record.severity;
    if (reviewNotes) reviewNotes.value = "";
    if (saveReviewBtn) saveReviewBtn.disabled = false;
    if (downloadReportBtn) downloadReportBtn.disabled = false;

    if (results) {
        results.innerHTML = `
            <h2>Inspection Result</h2>
            <img src="${escapeHTML(imageURL(imageUrl))}"
                alt="Inspected product"
                style="max-width:100%;max-height:300px;border-radius:10px">
            <h3>${escapeHTML(record.product)}</h3>
            <p>Condition: <strong>${escapeHTML(record.condition)}</strong></p>
            <p>Severity: <strong>${escapeHTML(record.severity)}</strong></p>
            <p>Defect Category: ${escapeHTML(record.defect_category)}</p>
            <p>Confidence: ${escapeHTML(record.confidence)}</p>
            <h3>Detected Defects</h3>
            ${defects.length
                ? `<ul>${defects.map(d => `<li>${escapeHTML(d)}</li>`).join("")}</ul>`
                : "<p>No visible defects identified.</p>"}
            <h3>Explanation</h3>
            <p>${escapeHTML(record.explanation)}</p>
            <h3>Recommendation</h3>
            <p>${escapeHTML(record.recommendation)}</p>
            ${record.humanReviewRequired ? "<p><strong>Human review required.</strong></p>" : ""}
            <p><small>AI inspection is preliminary and does not verify hidden or internal product safety.</small></p>
        `;

        results.style.display = "block";
    }

    renderDefectVisual(inspection, imageUrl);

    renderHistory();
    updateDashboard();
    updateAnalytics();
}

// ==========================================
// RUN AI INSPECTION
// ==========================================

inspectBtn?.addEventListener("click", async () => {
    if (!selectedImage) {
        showMessage("Please select a product image first.", "#ff6464");
        return;
    }

    const formData = new FormData();
    formData.append("productImage", selectedImage);

    inspectBtn.disabled = true;

    clearDefectVisual();

    showMessage("AI is inspecting your product...", "#20c997");

    try {
        const response = await fetch("/api/inspect", {
            method: "POST",
            credentials: "same-origin",
            body: formData
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || "Inspection failed.");
        }

        showInspectionResult(
            data.inspection,
            data.imageUrl,
            data.id
        );

        if (data.usage) {
            updateInspectionUsage(data.usage);
        }

        showMessage("Inspection completed successfully!", "#20c997");

    } catch (error) {
        showMessage(error.message, "#ff6464");

        if (error.message.toLowerCase().includes("daily inspection limit")) {
            updateInspectionUsage({ remaining: 0 });
        }

        if (error.message.toLowerCase().includes("log in")) {
            await logout();
        }

    } finally {
        inspectBtn.disabled = false;
    }
});

// ==========================================
// HUMAN REVIEW - SAVE TO POSTGRESQL
// ==========================================

saveReviewBtn?.addEventListener("click", async () => {
    if (!latestRecord) {
        if (reviewMessage) {
            reviewMessage.textContent = "Open an inspection record first.";
        }

        return;
    }

    const condition = finalCondition?.value || latestRecord.condition;
    const severity = finalSeverity?.value || latestRecord.severity;
    const notes = reviewNotes?.value.trim() || "";

    saveReviewBtn.disabled = true;

    try {
        await api(
            `/api/history/${encodeURIComponent(latestRecord.id)}/review`,
            jsonOptions("PATCH", {
                condition,
                severity,
                reviewNotes: notes
            })
        );

        latestRecord.condition = condition;
        latestRecord.severity = severity;
        latestRecord.reviewNotes = notes;
        latestRecord.reviewed = true;

        latestRecord.inspection = {
            ...(latestRecord.inspection || {}),
            condition,
            severity
        };

        renderHistory();
        updateDashboard();
        updateAnalytics();

        if (reviewMessage) {
            reviewMessage.textContent = "Human review saved successfully.";
        }

    } catch (error) {
        if (reviewMessage) {
            reviewMessage.textContent = error.message;
        }

    } finally {
        saveReviewBtn.disabled = false;
    }
});

// ==========================================
// PDF REPORT
// ==========================================

async function imageUrlToDataURL(url) {
    const response = await fetch(imageURL(url), {
        credentials: "same-origin"
    });

    if (!response.ok) {
        throw new Error("Unable to load inspection image.");
    }

    const blob = await response.blob();

    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;

        reader.readAsDataURL(blob);
    });
}

downloadReportBtn?.addEventListener("click", async () => {
    if (!latestRecord) {
        alert("Please inspect a product or open a history record first.");
        return;
    }

    if (!window.jspdf?.jsPDF) {
        alert("PDF library is not loaded.");
        return;
    }

    const { jsPDF } = window.jspdf;

    const pdf = new jsPDF();
    let y = 20;

    pdf.setFontSize(20);
    pdf.text("INSPECTRA AI", 20, y);

    y += 10;

    pdf.setFontSize(14);
    pdf.text("Product Quality Inspection Report", 20, y);

    y += 12;

    pdf.setFontSize(11);

    const fields = [
        ["Product", latestRecord.product],
        ["Condition", latestRecord.condition],
        ["Severity", latestRecord.severity],
        ["Defect Category", latestRecord.defect_category],
        ["Confidence", latestRecord.confidence],
        ["Date", new Date(latestRecord.createdAt).toLocaleString()],
        ["Human Reviewed", latestRecord.reviewed ? "Yes" : "No"],
        ["Review Notes", latestRecord.reviewNotes || "None"]
    ];

    for (const [label, value] of fields) {
        pdf.text(`${label}: ${String(value || "")}`, 20, y);
        y += 8;
    }

    if (latestRecord.image_url) {
        try {
            const image = await imageUrlToDataURL(latestRecord.image_url);

            if (y > 170) {
                pdf.addPage();
                y = 20;
            }

            pdf.text("Inspected Product Image", 20, y);

            y += 5;

            pdf.addImage(image, "JPEG", 20, y, 100, 65);

            y += 72;

        } catch (error) {
            console.warn("PDF image error:", error);
        }
    }

    const sections = [
        ["Defects", (latestRecord.defects || []).join(", ") || "None"],
        ["Explanation", latestRecord.explanation],
        ["Recommendation", latestRecord.recommendation]
    ];

    for (const [heading, content] of sections) {
        if (y > 260) {
            pdf.addPage();
            y = 20;
        }

        pdf.setFont(undefined, "bold");
        pdf.text(heading, 20, y);

        y += 7;

        pdf.setFont(undefined, "normal");

        const lines = pdf.splitTextToSize(
            String(content || "Not available"),
            170
        );

        for (const line of lines) {
            if (y > 280) {
                pdf.addPage();
                y = 20;
            }

            pdf.text(line, 20, y);
            y += 6;
        }

        y += 5;
    }

    pdf.setFontSize(9);

    pdf.text(
        "Disclaimer: AI visual inspection is preliminary. Human verification is recommended.",
        20,
        Math.min(y + 5, 285)
    );

    pdf.save("INSPECTRA_AI_Report.pdf");
});

// ==========================================
// AI QUALITY INSIGHTS
// ==========================================

generateInsightsBtn?.addEventListener("click", async () => {
    if (!inspectionHistory.length) {
        alert("Complete an inspection before generating insights.");
        return;
    }

    generateInsightsBtn.disabled = true;

    if (insightsResults) {
        insightsResults.textContent = "Generating AI quality insights...";
    }

    try {
        const data = await api("/api/insights", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({})
        });

        if (insightsResults) {
            insightsResults.textContent = data.insights;
        }

    } catch (error) {
        if (insightsResults) {
            insightsResults.textContent = error.message;
        }

    } finally {
        generateInsightsBtn.disabled = false;
    }
});

// ==========================================
// BEFORE & AFTER COMPARISON
// ==========================================

const beforeImageInput = $("beforeImageInput");
const afterImageInput = $("afterImageInput");

const beforeImagePreview = $("beforeImagePreview");
const afterImagePreview = $("afterImagePreview");

const beforePlaceholder = $("beforePlaceholder");
const afterPlaceholder = $("afterPlaceholder");

const compareImagesBtn = $("compareImagesBtn");
const comparisonMessage = $("comparisonMessage");
const comparisonResults = $("comparisonResults");
const comparisonReport = $("comparisonReport");

function updateCompareButton() {
    if (compareImagesBtn) {
        compareImagesBtn.disabled = !(beforeImageFile && afterImageFile);
    }
}

function handleComparisonImage(file, type) {
    if (!file) return;

    if (!file.type.startsWith("image/")) {
        alert("Please select a valid image.");
        return;
    }

    if (file.size > 10 * 1024 * 1024) {
        alert("Each image must be smaller than 10 MB.");
        return;
    }

    if (type === "before") {
        beforeImageFile = file;

        if (beforePreviewURL) {
            URL.revokeObjectURL(beforePreviewURL);
        }

        beforePreviewURL = URL.createObjectURL(file);

        if (beforeImagePreview) {
            beforeImagePreview.src = beforePreviewURL;
            beforeImagePreview.style.display = "block";
        }

        if (beforePlaceholder) {
            beforePlaceholder.style.display = "none";
        }

    } else {
        afterImageFile = file;

        if (afterPreviewURL) {
            URL.revokeObjectURL(afterPreviewURL);
        }

        afterPreviewURL = URL.createObjectURL(file);

        if (afterImagePreview) {
            afterImagePreview.src = afterPreviewURL;
            afterImagePreview.style.display = "block";
        }

        if (afterPlaceholder) {
            afterPlaceholder.style.display = "none";
        }
    }

    if (comparisonMessage) comparisonMessage.textContent = "";

    if (comparisonResults) {
        comparisonResults.style.display = "none";
    }

    updateCompareButton();
}

beforeImageInput?.addEventListener("change", function () {
    handleComparisonImage(this.files?.[0], "before");
});

afterImageInput?.addEventListener("change", function () {
    handleComparisonImage(this.files?.[0], "after");
});

function displayComparisonReport(comparison) {
    if (!comparisonReport || !comparisonResults) return;

    comparisonReport.replaceChildren();

    const fields = [
        ["Product", comparison.product],
        ["Overall Change", comparison.overallChange],
        ["New Defects", comparison.newDefects],
        ["Resolved Defects", comparison.resolvedDefects],
        ["Persistent Defects", comparison.persistentDefects],
        ["Observations", comparison.observations],
        ["Recommendation", comparison.recommendation],
        ["Confidence", comparison.confidence]
    ];

    fields.forEach(([heading, value]) => {
        const section = document.createElement("div");
        section.style.marginBottom = "15px";

        const title = document.createElement("h4");
        title.textContent = heading;

        const content = document.createElement("p");

        content.textContent = Array.isArray(value)
            ? (value.length ? value.join("; ") : "None identified")
            : (value || "Not available");

        section.append(title, content);

        comparisonReport.appendChild(section);
    });

    if (comparison.humanReviewRequired) {
        const warning = document.createElement("p");

        warning.textContent =
            "Human verification is required before making a final quality decision.";

        warning.style.color = "#ff6464";

        comparisonReport.appendChild(warning);
    }

    comparisonResults.style.display = "block";

    comparisonResults.scrollIntoView({
        behavior: "smooth"
    });
}

compareImagesBtn?.addEventListener("click", async () => {
    if (!beforeImageFile || !afterImageFile) {
        alert("Please select both product images.");
        return;
    }

    const formData = new FormData();

    formData.append("beforeImage", beforeImageFile);
    formData.append("afterImage", afterImageFile);

    compareImagesBtn.disabled = true;

    if (comparisonMessage) {
        comparisonMessage.textContent =
            "AI is comparing both product images...";
    }

    if (comparisonResults) {
        comparisonResults.style.display = "none";
    }

    try {
        const response = await fetch("/api/compare", {
            method: "POST",
            credentials: "same-origin",
            body: formData
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || "Image comparison failed.");
        }

        displayComparisonReport(data.comparison);

        if (comparisonMessage) {
            comparisonMessage.textContent =
                "AI comparison completed successfully!";
        }

    } catch (error) {
        if (comparisonMessage) {
            comparisonMessage.textContent = error.message;
        }

    } finally {
        updateCompareButton();
    }
});

// ==========================================
// START APPLICATION
// ==========================================

createInspectionUsageDisplay();
initializeAuth();

console.log("INSPECTRA AI frontend loaded.");