
# INSPECTRA AI

### AI-Powered Visual Product Quality Inspection System

INSPECTRA AI is an AI-powered product quality inspection platform that uses Google's Gemini AI to analyse product images, identify visible defects, evaluate product condition, and generate inspection reports.

## Features

- AI-powered product image inspection
- Visible defect detection and classification
- Defect severity assessment
- Visual defect location highlighting
- AI-generated recommendations
- Human review and verification
- Before-and-after product comparison
- Inspection history and search
- Quality analytics dashboard
- AI-generated quality insights
- PDF inspection reports

## Technology Stack

| Technology | Purpose |
|---|---|
| HTML5 | Website structure |
| CSS3 | User interface |
| JavaScript | Frontend functionality |
| Node.js | Backend runtime |
| Express.js | Backend framework |
| Google Gemini AI | AI image analysis |
| Sharp | Image processing |
| Multer | Image uploads |
| Chart.js | Analytics |
| jsPDF | PDF reports |

## Project Structure

```text
INSPECTRA-AI/
├── public/
│   ├── index.html
│   ├── style.css
│   └── script.js
├── uploads/
├── server.js
├── package.json
├── package-lock.json
├── .gitignore
└── README.md
```

## Installation and Setup

### 1. Clone the repository

```bash
git clone https://github.com/yashtelasinge2007/INSPECTRA-AI.git
```

### 2. Enter the project directory

```bash
cd INSPECTRA-AI
```

### 3. Install dependencies

```bash
npm install
```

### 4. Configure Gemini API

Create a `.env` file in the project root:

```env
GEMINI_API_KEY=YOUR_GEMINI_API_KEY
```

Replace the placeholder with your own Gemini API key.

### 5. Start the application

```bash
node server.js
```

### 6. Open in browser

```text
http://localhost:3000
```

## How It Works

1. Upload a product image.
2. Gemini AI analyses the visible product condition.
3. The system identifies potential defects.
4. Results include severity, explanation, and recommendations.
5. Users can review and verify AI findings.
6. Inspection reports can be downloaded as PDFs.

## Future Improvements

- Real-time camera-based inspection
- Advanced defect detection models
- Multiple product category support
- Cloud-based inspection history
- Improved accuracy benchmarking
- Production deployment

## Important Disclaimer

INSPECTRA AI is a prototype for visual quality inspection. Image-based AI analysis is preliminary and cannot verify hidden defects or guarantee product safety. Human verification is recommended before final quality decisions.

## Developer

**Project:** INSPECTRA AI

**GitHub:** [yashtelasinge2007](https://github.com/yashtelasinge2007)

**Repository:** [INSPECTRA-AI](https://github.com/yashtelasinge2007/INSPECTRA-AI)

---

*Built with AI and engineering innovation.*
