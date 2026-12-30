window.LAB_CONFIG = {
  "id": "06_FDM_Infill_Patterns_and_Density",
  "title": "Lab 06 — FDM Infill Patterns & Density",
  "printer": "fdm",
  "constructionMode": false,
  "allowUnsupportedDemo": false,
  "defaultSampleId": "calibration-cube",
  "models": [
    "calibration-cube",
    "l-bracket",
    "impeller",
    "intricate-housing"
  ],
  "controls": [
    "import",
    "material",
    "supports",
    "layerHeight",
    "infill",
    "metrics"
  ],
  "tutorialSteps": [
    {
      "title": "Select Model",
      "selector": "[data-tour=\"source-tabs\"]",
      "body": "Choose a benchmark part or import your own .stl file."
    },
    {
      "title": "Pick Infill Pattern & Density",
      "selector": "[data-tour=\"slicer-card\"]",
      "body": "Switch between Grid, Honeycomb, and Gyroid infill and slide Density from 0% (hollow) to 100% (solid). Scrub layers during printing to inspect inside."
    },
    {
      "title": "Watch Live Metrics Update",
      "selector": "[data-tour=\"metrics-card\"]",
      "body": "Compare real-time Print Time, Weight, Structural Strength (MPa), and Finished Quality Score as infill changes."
    },
    {
      "title": "Slice & Print",
      "selector": "[data-tour=\"send-gcode-btn\"]",
      "body": "Start printing and scrub layers mid-print to see the exact internal infill pattern."
    }
  ]
};
