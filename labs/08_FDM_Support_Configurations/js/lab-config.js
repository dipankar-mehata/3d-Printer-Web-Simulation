window.LAB_CONFIG = {
  "id": "08_FDM_Support_Configurations",
  "title": "Lab 08 — FDM Support Configurations",
  "printer": "fdm",
  "constructionMode": false,
  "allowUnsupportedDemo": false,
  "defaultSampleId": "overhang-test",
  "models": [
    "overhang-test",
    "l-bracket",
    "impeller",
    "overhang-90-block"
  ],
  "controls": [
    "import",
    "material",
    "supportConfig"
  ],
  "tutorialSteps": [
    {
      "title": "Select Overhang Part",
      "selector": "[data-tour=\"source-tabs\"]",
      "body": "Pick Overhang Bridge Test, L-Bracket, Impeller, 90° Overhang Block, or import an .stl."
    },
    {
      "title": "Tune Support Configuration",
      "selector": "[data-tour=\"supports-card\"]",
      "body": "Compare Linear vs Tree supports, adjust Support Density, Contact Z-Distance Gap, and Support Interface Layer to optimize ease of removal."
    },
    {
      "title": "Print & Remove Supports",
      "selector": "[data-tour=\"send-gcode-btn\"]",
      "body": "Slice & Print, then remove supports in the Finish view and compare underside finish quality."
    }
  ]
};
