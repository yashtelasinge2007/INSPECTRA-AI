
// ==========================================
// INSPECTRA AI - COMPLETE UPDATED FRONTEND
// ==========================================

// ==========================================
// HTML ELEMENTS
// ==========================================

const imageInput = document.getElementById("imageInput");
const preview = document.getElementById("preview");
const previewPlaceholder = document.getElementById("previewPlaceholder");
const inspectBtn = document.getElementById("inspectBtn");
const message = document.getElementById("message");
const results = document.getElementById("results");

const defectVisualSection = document.getElementById("defectVisualSection");
const defectImage = document.getElementById("defectImage");
const defectOverlay = document.getElementById("defectOverlay");
const defectList = document.getElementById("defectList");

const downloadReportBtn = document.getElementById("downloadReportBtn");
const generateInsightsBtn = document.getElementById("generateInsightsBtn");
const insightsResults = document.getElementById("insightsResults");

const finalCondition = document.getElementById("finalCondition");
const finalSeverity = document.getElementById("finalSeverity");
const reviewNotes = document.getElementById("reviewNotes");
const saveReviewBtn = document.getElementById("saveReviewBtn");
const reviewMessage = document.getElementById("reviewMessage");

const historyList = document.getElementById("historyList");
const historySearch = document.getElementById("historySearch");
const historyFilter = document.getElementById("historyFilter");

// ==========================================
// APPLICATION STATE
// ==========================================

let selectedImage = null;
let previewURL = null;
let latestRecord = null;
let latestInspection = null;
let inspectionHistory = [];

try {
    inspectionHistory = JSON.parse(
        localStorage.getItem("inspectraHistory") || "[]"
    );

    if (!Array.isArray(inspectionHistory)) {
        inspectionHistory = [];
    }
} catch (error) {
    console.error("History loading error:", error);
    inspectionHistory = [];
}

// ==========================================
// HELPER FUNCTIONS
// ==========================================

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

function saveHistory() {
    localStorage.setItem(
        "inspectraHistory",
        JSON.stringify(inspectionHistory)
    );
}

function getDefectCategory(inspection) {
    return inspection.defectCategory ||
        inspection.defect_category ||
        "General";
}

function getDefects(inspection) {
    return Array.isArray(inspection.defects)
        ? inspection.defects
        : [];
}

function getImageFilename(imageUrl) {
    if (!imageUrl) return null;

    try {
        const url = new URL(imageUrl, window.location.origin);
        return decodeURIComponent(url.pathname.split("/").pop());
    } catch {
        return null;
    }
}

function showMessage(text, color = "") {
    if (!message) return;

    message.textContent = text;

    if (color) {
        message.style.color = color;
    }
}

// ==========================================
// AI DEFECT VISUALISATION
// ==========================================

function clearDefectVisual() {
    if (defectOverlay) {
        defectOverlay.replaceChildren();
    }

    if (defectList) {
        defectList.textContent = "";
    }

    if (defectVisualSection) {
        defectVisualSection.style.display = "none";
    }
}

function renderDefectVisual(inspection, imageUrl) {
    if (
        !defectVisualSection ||
        !defectImage ||
        !defectOverlay ||
        !defectList
    ) {
        console.warn("Defect visualisation elements not found.");
        return;
    }

    clearDefectVisual();

    if (!imageUrl) return;

    defectImage.src = imageUrl;
    defectVisualSection.style.display = "block";

    const locations = Array.isArray(inspection.defectLocations)
        ? inspection.defectLocations
        : [];

    if (locations.length === 0) {
        defectList.textContent =
            "No confidently located defects were identified. " +
            "Please manually review the inspection findings.";
        return;
    }

    const svgNamespace = "http://www.w3.org/2000/svg";

    locations.forEach((item, index) => {
        if (
            !item ||
            !Array.isArray(item.box_2d) ||
            item.box_2d.length !== 4
        ) {
            return;
        }

        const [ymin, xmin, ymax, xmax] =
            item.box_2d.map(Number);

        if (
            ![ymin, xmin, ymax, xmax].every(Number.isFinite) ||
            ymin < 0 || xmin < 0 ||
            ymax > 1000 || xmax > 1000 ||
            ymax <= ymin || xmax <= xmin
        ) {
            return;
        }

        const label = String(item.label || `Defect ${index + 1}`);

        const rectangle = document.createElementNS(
            svgNamespace,
            "rect"
        );

        rectangle.setAttribute("x", xmin);
        rectangle.setAttribute("y", ymin);
        rectangle.setAttribute("width", xmax - xmin);
        rectangle.setAttribute("height", ymax - ymin);
        rectangle.setAttribute("class", "defect-box");

        defectOverlay.appendChild(rectangle);

        const text = document.createElementNS(
            svgNamespace,
            "text"
        );

        text.setAttribute("x", xmin);
        text.setAttribute("y", Math.max(18, ymin - 8));
        text.setAttribute("class", "defect-label");
        text.textContent = `${index + 1}. ${label}`;

        defectOverlay.appendChild(text);

        const listItem = document.createElement("div");
        listItem.className = "defect-item";

        const title = document.createElement("strong");
        title.textContent = `${index + 1}. ${label}`;

        const confidence = document.createElement("p");
        confidence.textContent =
            "AI confidence: " +
            (item.confidence || "Not provided");

        listItem.appendChild(title);
        listItem.appendChild(confidence);

        defectList.appendChild(listItem);
    });

    if (!defectList.children.length) {
        defectList.textContent =
            "No valid defect locations were returned by the AI. " +
            "Please review the inspection manually.";
    }
}

// ==========================================
// IMAGE PREVIEW
// ==========================================

if (imageInput) {
    imageInput.addEventListener("change", function () {
        const file = this.files && this.files[0];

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

        clearDefectVisual();

        if (previewURL) {
            URL.revokeObjectURL(previewURL);
        }

        previewURL = URL.createObjectURL(file);

        if (preview) {
            preview.src = previewURL;
            preview.style.display = "block";
        }

        if (previewPlaceholder) {
            previewPlaceholder.style.display = "none";
        }

        showMessage("Image selected successfully!", "#20c997");

        if (inspectBtn) {
            inspectBtn.disabled = false;
        }
    });
}

// ==========================================
// UPDATED DASHBOARD STATISTICS
// ==========================================

function updateDashboard() {
    const totalElement = document.getElementById("total");
    const defectsElement = document.getElementById("defects");

    const passedElement = document.getElementById("dashboardPassed");
    const failedElement = document.getElementById("dashboardFailed");
    const pendingElement = document.getElementById("dashboardPending");

    const recentActivity = document.getElementById(
        "dashboardRecentActivity"
    );

    const total = inspectionHistory.length;

    const passed = inspectionHistory.filter(item =>
        String(item.condition || "").toLowerCase() === "pass"
    ).length;

    const failed = inspectionHistory.filter(item =>
        String(item.condition || "").toLowerCase() === "fail"
    ).length;

    const pending = inspectionHistory.filter(item =>
        item.reviewed !== true
    ).length;

    const defectCount = inspectionHistory.filter(item =>
        item.defects_found === true ||
        (Array.isArray(item.defects) && item.defects.length > 0)
    ).length;

    if (totalElement) {
        totalElement.textContent = total;
    }

    if (defectsElement) {
        defectsElement.textContent = defectCount;
    }

    if (passedElement) {
        passedElement.textContent = passed;
    }

    if (failedElement) {
        failedElement.textContent = failed;
    }

    if (pendingElement) {
        pendingElement.textContent = pending;
    }

    // RECENT INSPECTION ACTIVITY

    if (recentActivity) {
        const recentRecords = inspectionHistory.slice(0, 5);

        if (recentRecords.length === 0) {
            recentActivity.innerHTML = `
                <div class="empty-activity">
                    No inspections yet.
                    Start your first AI inspection!
                </div>
            `;
        } else {
            recentActivity.innerHTML = recentRecords.map(item => {
                const condition = String(item.condition || "Review");

                const statusClass =
                    condition.toLowerCase() === "pass"
                        ? "status-pass"
                        : condition.toLowerCase() === "fail"
                            ? "status-fail"
                            : "status-review";

                return `
                    <div class="activity-item">
                        <div>
                            <strong>
                                ${escapeHTML(item.product || "Unknown Product")}
                            </strong>

                            <small>
                                ${escapeHTML(item.date || "Date unavailable")}
                            </small>
                        </div>

                        <span class="activity-status ${statusClass}">
                            ${escapeHTML(condition)}
                        </span>
                    </div>
                `;
            }).join("");
        }
    }
}

// ==========================================
// ADVANCED AI ANALYTICS
// ==========================================

function updateAnalytics() {
    const total = inspectionHistory.length;

    const countCondition = condition =>
        inspectionHistory.filter(item =>
            String(item.condition || "").toLowerCase() ===
            condition.toLowerCase()
        ).length;

    const pass = countCondition("Pass");
    const fail = countCondition("Fail");
    const review = countCondition("Review");

    const qualityScore = total
        ? Math.round((pass / total) * 100)
        : 0;

    const failureRate = total
        ? Math.round((fail / total) * 100)
        : 0;

    const qualityElement = document.getElementById("qualityScore");
    const passElement = document.getElementById("passRate");
    const failureElement = document.getElementById("failureRate");
    const reviewElement = document.getElementById("reviewCount");

    if (qualityElement) qualityElement.textContent = qualityScore + "%";
    if (passElement) passElement.textContent = qualityScore + "%";
    if (failureElement) failureElement.textContent = failureRate + "%";
    if (reviewElement) reviewElement.textContent = review;

    if (typeof Chart === "undefined") {
        console.warn("Chart.js is not loaded.");
        return;
    }

    createAnalyticsChart(
        "resultChart",
        "doughnut",
        ["Pass", "Fail", "Review"],
        [pass, fail, review],
        "Inspection Results"
    );

    const severities = ["Critical", "Major", "Minor", "None"];

    const severityCounts = severities.map(severity =>
        inspectionHistory.filter(item =>
            String(item.severity || "").toLowerCase() ===
            severity.toLowerCase()
        ).length
    );

    createAnalyticsChart(
        "severityChart",
        "bar",
        severities,
        severityCounts,
        "Defect Severity"
    );

    const products = [
        ...new Set(
            inspectionHistory.map(item =>
                item.product || "Unknown Product"
            )
        )
    ];

    const productPassRates = products.map(product => {
        const records = inspectionHistory.filter(item =>
            (item.product || "Unknown Product") === product
        );

        const passed = records.filter(item =>
            item.condition === "Pass"
        ).length;

        return records.length
            ? Math.round((passed / records.length) * 100)
            : 0;
    });

    createAnalyticsChart(
        "productChart",
        "bar",
        products,
        productPassRates,
        "Product Pass Rate (%)"
    );

    const monthlyRecords = {};

    inspectionHistory.forEach(item => {
        const date = item.createdAt
            ? new Date(item.createdAt)
            : new Date(item.date);

        if (Number.isNaN(date.getTime())) return;

        const month = date.toLocaleString("en-US", {
            month: "short",
            year: "numeric"
        });

        monthlyRecords[month] = (monthlyRecords[month] || 0) + 1;
    });

    const sortedMonths = Object.keys(monthlyRecords).sort(
        (a, b) => new Date(a) - new Date(b)
    );

    createAnalyticsChart(
        "monthlyChart",
        "line",
        sortedMonths,
        sortedMonths.map(month => monthlyRecords[month]),
        "Monthly Inspections"
    );

    const categories = {};

    inspectionHistory.forEach(item => {
        const defects = Array.isArray(item.defects)
            ? item.defects
            : [];

        if (item.defects_found === true || defects.length > 0) {
            const category = item.defect_category || "General";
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
// CHART CREATION
// ==========================================

function createAnalyticsChart(id, type, labels, values, title) {
    const canvas = document.getElementById(id);

    if (!canvas || typeof Chart === "undefined") return;

    const existingChart = Chart.getChart(canvas);

    if (existingChart) {
        existingChart.destroy();
    }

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
            scales: type === "bar" || type === "line"
                ? {
                    y: {
                        beginAtZero: true
                    }
                }
                : {}
        }
    });
}

// ==========================================
// INSPECTION HISTORY
// ==========================================

function renderHistory() {
    if (!historyList) return;

    const searchText = historySearch
        ? historySearch.value.toLowerCase().trim()
        : "";

    const filterValue = historyFilter
        ? historyFilter.value
        : "All";

    const filteredHistory = inspectionHistory.filter(item => {
        const matchesSearch = String(item.product || "")
            .toLowerCase()
            .includes(searchText);

        const matchesFilter =
            filterValue === "All" ||
            item.condition === filterValue;

        return matchesSearch && matchesFilter;
    });

    if (filteredHistory.length === 0) {
        historyList.innerHTML =
            "<p>No matching inspection records found.</p>";
        return;
    }

    historyList.innerHTML = filteredHistory.map(item => {
        const imageHTML = item.image_url
            ? `<img src="${escapeHTML(item.image_url)}"
                alt="Inspected product"
                style="width:90px;height:75px;object-fit:cover;border-radius:8px;">`
            : "";

        return `
            <div class="history-item">
                ${imageHTML}

                <div class="history-details">
                    <h3>${escapeHTML(item.product)}</h3>

                    <p>Condition:
                        <strong>${escapeHTML(item.condition)}</strong>
                    </p>

                    <p>Severity: ${escapeHTML(item.severity)}</p>

                    <p>Category:
                        ${escapeHTML(item.defect_category || "General")}
                    </p>

                    <p>Date: ${escapeHTML(item.date)}</p>

                    <p>
                        ${item.reviewed ? "Human reviewed" : "AI inspection"}
                    </p>

                    <button data-action="view"
                        data-id="${escapeHTML(item.id)}">
                        View Details
                    </button>

                    <button data-action="delete"
                        data-id="${escapeHTML(item.id)}">
                        Delete
                    </button>
                </div>
            </div>
            <hr>
        `;
    }).join("");
}

if (historySearch) {
    historySearch.addEventListener("input", renderHistory);
}

if (historyFilter) {
    historyFilter.addEventListener("change", renderHistory);
}

// ==========================================
// VIEW AND DELETE HISTORY
// ==========================================

if (historyList) {
    historyList.addEventListener("click", async function (event) {
        const button = event.target.closest("button[data-action]");

        if (!button) return;

        const id = button.dataset.id;

        const index = inspectionHistory.findIndex(
            item => String(item.id) === String(id)
        );

        if (index === -1) return;

        const record = inspectionHistory[index];

        if (button.dataset.action === "view") {
            latestRecord = record;
            latestInspection = record.inspection || record;

            if (typeof navigateToPage === "function") {
                navigateToPage("inspection");
            }

            renderDefectVisual(
                latestInspection,
                record.image_url
            );

            if (results) {
                results.innerHTML = `
                    <h2>Inspection Details</h2>

                    ${record.image_url
                        ? `<img src="${escapeHTML(record.image_url)}"
                            style="max-width:100%;max-height:300px;border-radius:10px;">`
                        : ""}

                    <h3>${escapeHTML(record.product)}</h3>

                    <p>Condition: ${escapeHTML(record.condition)}</p>
                    <p>Severity: ${escapeHTML(record.severity)}</p>
                    <p>Category: ${escapeHTML(record.defect_category)}</p>

                    <p>Explanation:
                        ${escapeHTML(record.explanation || "Not available")}
                    </p>

                    <p>Recommendation:
                        ${escapeHTML(record.recommendation || "Not available")}
                    </p>

                    <p>Confidence:
                        ${escapeHTML(record.confidence || "Not available")}
                    </p>

                    <h3>Defects</h3>

                    <ul>
                        ${(record.defects || []).map(defect =>
                            `<li>${escapeHTML(defect)}</li>`
                        ).join("")}
                    </ul>
                `;

                results.style.display = "block";
                results.scrollIntoView({ behavior: "smooth" });
            }

            if (finalCondition) finalCondition.value = record.condition;
            if (finalSeverity) finalSeverity.value = record.severity;
            if (reviewNotes) reviewNotes.value = record.reviewNotes || "";

            if (saveReviewBtn) saveReviewBtn.disabled = false;
            if (downloadReportBtn) downloadReportBtn.disabled = false;

            return;
        }

        if (button.dataset.action === "delete") {
            const confirmed = confirm(
                "Delete this inspection record and its stored image?"
            );

            if (!confirmed) return;

            button.disabled = true;

            try {
                if (record.image_url) {
                    const filename = getImageFilename(record.image_url);

                    if (filename) {
                        const response = await fetch(
                            `/api/inspection-image/${encodeURIComponent(filename)}`,
                            { method: "DELETE" }
                        );

                        const data = await response.json();

                        if (!response.ok || !data.success) {
                            throw new Error(
                                data.message || "Image deletion failed."
                            );
                        }
                    }
                }

                inspectionHistory.splice(index, 1);

                saveHistory();
                renderHistory();
                updateDashboard();
                updateAnalytics();

                if (latestRecord && latestRecord.id === id) {
                    latestRecord = null;
                    latestInspection = null;

                    clearDefectVisual();

                    if (saveReviewBtn) saveReviewBtn.disabled = true;
                    if (downloadReportBtn) downloadReportBtn.disabled = true;
                }

                alert("Inspection record deleted successfully.");

            } catch (error) {
                console.error("Delete error:", error);
                alert(error.message || "Could not delete the inspection.");
                button.disabled = false;
            }
        }
    });
}

// ==========================================
// DISPLAY INSPECTION RESULT
// ==========================================

function showInspectionResult(inspection, imageUrl = null) {
    latestInspection = inspection;

    const defects = getDefects(inspection);

    const record = {
        id: crypto.randomUUID
            ? crypto.randomUUID()
            : String(Date.now()),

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
        date: new Date().toLocaleString(),
        createdAt: new Date().toISOString(),
        source: "AI",
        image_url: imageUrl,
        reviewed: false,
        reviewNotes: "",
        inspection
    };

    latestRecord = record;

    inspectionHistory.unshift(record);

    if (inspectionHistory.length > 50) {
        inspectionHistory = inspectionHistory.slice(0, 50);
    }

    saveHistory();

    if (finalCondition) finalCondition.value = record.condition;
    if (finalSeverity) finalSeverity.value = record.severity;
    if (reviewNotes) reviewNotes.value = "";

    if (saveReviewBtn) saveReviewBtn.disabled = false;

    if (results) {
        results.innerHTML = `
            <h2>Inspection Result</h2>

            ${imageUrl
                ? `<img src="${escapeHTML(imageUrl)}"
                    alt="Inspected product"
                    style="max-width:100%;max-height:300px;border-radius:10px;">`
                : ""}

            <h3>${escapeHTML(record.product)}</h3>

            <p>Condition:
                <strong>${escapeHTML(record.condition)}</strong>
            </p>

            <p>Severity:
                <strong>${escapeHTML(record.severity)}</strong>
            </p>

            <p>Defect Category:
                ${escapeHTML(record.defect_category)}
            </p>

            <p>Confidence: ${escapeHTML(record.confidence)}</p>

            <h3>Detected Defects</h3>

            ${defects.length
                ? `<ul>${defects.map(defect =>
                    `<li>${escapeHTML(defect)}</li>`
                ).join("")}</ul>`
                : "<p>No visible defects identified.</p>"}

            <h3>Explanation</h3>
            <p>${escapeHTML(record.explanation)}</p>

            <h3>Recommendation</h3>
            <p>${escapeHTML(record.recommendation)}</p>

            ${record.humanReviewRequired
                ? "<p><strong>Human review required.</strong></p>"
                : ""}

            <p><small>
                AI visual inspection is preliminary and does not verify
                hidden or internal product safety.
            </small></p>
        `;

        results.style.display = "block";
    }

    renderDefectVisual(inspection, imageUrl);

    if (downloadReportBtn) {
        downloadReportBtn.disabled = false;
    }

    renderHistory();
    updateDashboard();
    updateAnalytics();
}

// ==========================================
// RUN AI INSPECTION
// ==========================================

if (inspectBtn) {
    inspectBtn.addEventListener("click", async function () {
        if (!selectedImage) {
            showMessage("Please select a product image first.", "#ff6464");
            return;
        }

        const formData = new FormData();
        formData.append("productImage", selectedImage);

        inspectBtn.disabled = true;

        clearDefectVisual();

        showMessage(
            "AI is inspecting your product...",
            "#20c997"
        );

        try {
            const response = await fetch("/api/inspect", {
                method: "POST",
                body: formData
            });

            const data = await response.json();

            if (!response.ok || !data.success) {
                throw new Error(data.message || "Inspection failed.");
            }

            showInspectionResult(
                data.inspection,
                data.imageUrl
            );

            showMessage(
                "Inspection completed successfully!",
                "#20c997"
            );

        } catch (error) {
            console.error("Inspection error:", error);

            showMessage(
                error.message || "Unable to inspect image.",
                "#ff6464"
            );

        } finally {
            inspectBtn.disabled = false;
        }
    });
}

// ==========================================
// HUMAN REVIEW
// ==========================================

if (saveReviewBtn) {
    saveReviewBtn.addEventListener("click", function () {
        if (!latestRecord) {
            if (reviewMessage) {
                reviewMessage.textContent =
                    "Please inspect a product or open a history record first.";
            }
            return;
        }

        const condition = finalCondition
            ? finalCondition.value
            : latestRecord.condition;

        const severity = finalSeverity
            ? finalSeverity.value
            : latestRecord.severity;

        const notes = reviewNotes
            ? reviewNotes.value.trim()
            : "";

        latestRecord.condition = condition;
        latestRecord.severity = severity;
        latestRecord.reviewNotes = notes;
        latestRecord.reviewed = true;

        latestRecord.inspection = {
            ...(latestRecord.inspection || {}),
            condition,
            severity
        };

        saveHistory();
        renderHistory();
        updateDashboard();
        updateAnalytics();

        if (reviewMessage) {
            reviewMessage.textContent =
                "Human review saved successfully!";
        }
    });
}

// ==========================================
// IMAGE TO DATA URL FOR PDF
// ==========================================

async function imageUrlToDataURL(url) {
    const response = await fetch(url);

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

// ==========================================
// PDF REPORT GENERATION
// ==========================================

if (downloadReportBtn) {
    downloadReportBtn.addEventListener("click", async function () {
        if (!latestRecord) {
            alert("Please inspect a product or open a history record first.");
            return;
        }

        if (!window.jspdf || !window.jspdf.jsPDF) {
            alert("PDF library is not loaded. Check index.html.");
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
            ["Date", latestRecord.date],
            ["Human Reviewed", latestRecord.reviewed ? "Yes" : "No"],
            ["Review Notes", latestRecord.reviewNotes || "None"]
        ];

        for (const [label, value] of fields) {
            pdf.text(`${label}: ${String(value || "")}`, 20, y);
            y += 8;
        }

        if (latestRecord.image_url) {
            try {
                const imageData = await imageUrlToDataURL(
                    latestRecord.image_url
                );

                if (y > 170) {
                    pdf.addPage();
                    y = 20;
                }

                pdf.text("Inspected Product Image", 20, y);
                y += 5;

                pdf.addImage(imageData, "JPEG", 20, y, 100, 65);

                y += 72;

            } catch (error) {
                console.error("PDF image error:", error);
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
}

// ==========================================
// AI QUALITY INSIGHTS
// ==========================================

if (generateInsightsBtn) {
    generateInsightsBtn.addEventListener("click", async function () {
        if (inspectionHistory.length === 0) {
            alert("Complete an inspection before generating insights.");
            return;
        }

        generateInsightsBtn.disabled = true;

        if (insightsResults) {
            insightsResults.textContent =
                "Generating AI quality insights...";
        }

        try {
            const response = await fetch("/api/insights", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    history: inspectionHistory
                })
            });

            const data = await response.json();

            if (!response.ok || !data.success) {
                throw new Error(
                    data.message || "Unable to generate insights."
                );
            }

            if (insightsResults) {
                insightsResults.textContent = data.insights;
            }

        } catch (error) {
            console.error("Insights error:", error);

            if (insightsResults) {
                insightsResults.textContent = error.message;
            }

        } finally {
            generateInsightsBtn.disabled = false;
        }
    });
}

// ==========================================
// INITIALIZE APPLICATION
// ==========================================

renderHistory();
updateDashboard();
updateAnalytics();

console.log("INSPECTRA AI frontend loaded successfully.");

// ==========================================
// BEFORE & AFTER AI PRODUCT COMPARISON
// ==========================================

const beforeImageInput = document.getElementById("beforeImageInput");
const afterImageInput = document.getElementById("afterImageInput");

const beforeImagePreview = document.getElementById("beforeImagePreview");
const afterImagePreview = document.getElementById("afterImagePreview");

const beforePlaceholder = document.getElementById("beforePlaceholder");
const afterPlaceholder = document.getElementById("afterPlaceholder");

const compareImagesBtn = document.getElementById("compareImagesBtn");
const comparisonMessage = document.getElementById("comparisonMessage");
const comparisonResults = document.getElementById("comparisonResults");
const comparisonReport = document.getElementById("comparisonReport");

let beforeImageFile = null;
let afterImageFile = null;
let beforePreviewURL = null;
let afterPreviewURL = null;

// ==========================================
// COMPARISON BUTTON
// ==========================================

function updateCompareButton() {
    if (compareImagesBtn) {
        compareImagesBtn.disabled = !(
            beforeImageFile && afterImageFile
        );
    }
}

// ==========================================
// COMPARISON IMAGE PREVIEW
// ==========================================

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

    if (comparisonMessage) {
        comparisonMessage.textContent = "";
    }

    if (comparisonResults) {
        comparisonResults.style.display = "none";
    }

    updateCompareButton();
}

if (beforeImageInput) {
    beforeImageInput.addEventListener("change", function () {
        handleComparisonImage(this.files[0], "before");
    });
}

if (afterImageInput) {
    afterImageInput.addEventListener("change", function () {
        handleComparisonImage(this.files[0], "after");
    });
}

// ==========================================
// DISPLAY COMPARISON REPORT
// ==========================================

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

        if (Array.isArray(value)) {
            content.textContent = value.length
                ? value.join("; ")
                : "None identified";
        } else {
            content.textContent = value || "Not available";
        }

        section.appendChild(title);
        section.appendChild(content);

        comparisonReport.appendChild(section);
    });

    if (comparison.humanReviewRequired === true) {
        const warning = document.createElement("p");

        warning.textContent =
            "Human verification is required before making a final quality decision.";

        warning.style.color = "#ff6464";

        comparisonReport.appendChild(warning);
    }

    comparisonResults.style.display = "block";
    comparisonResults.scrollIntoView({ behavior: "smooth" });
}

// ==========================================
// RUN AI COMPARISON
// ==========================================

if (compareImagesBtn) {
    compareImagesBtn.addEventListener("click", async function () {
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
                body: formData
            });

            const data = await response.json();

            if (!response.ok || !data.success) {
                throw new Error(
                    data.message || "Image comparison failed."
                );
            }

            displayComparisonReport(data.comparison);

            if (comparisonMessage) {
                comparisonMessage.textContent =
                    "AI comparison completed successfully!";
            }

        } catch (error) {
            console.error("Comparison error:", error);

            if (comparisonMessage) {
                comparisonMessage.textContent =
                    error.message || "Unable to compare images.";
            }

        } finally {
            updateCompareButton();
        }
    });
}

console.log("INSPECTRA AI comparison feature loaded.");
