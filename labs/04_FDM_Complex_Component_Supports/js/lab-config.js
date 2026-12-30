window.LAB_CONFIG = {
  "id": "04_FDM_Complex_Component_Supports",
  "title": "Lab 04 — FDM Complex Component (Supports)",
  "printer": "fdm",
  "constructionMode": false,
  "allowUnsupportedDemo": false,
  "defaultSampleId": "impeller",
  "models": [
    "impeller",
    "pipe-manifold",
    "organic-bracket"
  ],
  "controls": [
    "import",
    "material",
    "supports"
  ],
  "tutorialSteps": [
    {
      "title": "Select Complex Geometry",
      "selector": "[data-tour=\"source-tabs\"]",
      "body": "Load Impeller Rotor, Pipe Manifold, Organic Bracket, or import a custom .stl mesh."
    },
    {
      "title": "Choose Material",
      "selector": "[data-tour=\"material-card\"]",
      "body": "Set PLA, PETG, or ABS for accurate temperature, mass, and strength calculations."
    },
    {
      "title": "Configure Tree or Linear Supports",
      "selector": "[data-tour=\"supports-card\"]",
      "body": "Turn Supports ON and compare Tree vs Linear support placement underneath curved overhangs and blades."
    },
    {
      "title": "Print & Inspect Finish",
      "selector": "[data-tour=\"send-gcode-btn\"]",
      "body": "Click Slice & Print to simulate layer-by-layer printing and detach supports afterward."
    }
  ]
};
