window.LAB_CONFIG = {
  "id": "05_FDM_Layer_Height_and_Speed",
  "title": "Lab 05 — FDM Layer Height & Print Speed",
  "printer": "fdm",
  "constructionMode": false,
  "allowUnsupportedDemo": false,
  "defaultSampleId": "sloped-gauge",
  "models": [
    "sloped-gauge",
    "impeller",
    "pipe-manifold",
    "l-bracket"
  ],
  "controls": [
    "import",
    "material",
    "supports",
    "layerHeight",
    "speed"
  ],
  "tutorialSteps": [
    {
      "title": "Choose Test Model",
      "selector": "[data-tour=\"source-tabs\"]",
      "body": "Use the Overhang Angle Gauge, Impeller, Pipe Manifold, L-Bracket, or import an .stl file."
    },
    {
      "title": "Adjust Layer Height & Print Speed",
      "selector": "[data-tour=\"slicer-card\"]",
      "body": "Lower layer height (0.08–0.12 mm) creates smooth, tightly packed layers; higher values (0.28–0.36 mm) show thick visible ridges and print faster."
    },
    {
      "title": "Manage Supports",
      "selector": "[data-tour=\"supports-card\"]",
      "body": "Enable supports if the chosen model has steep downward overhangs."
    },
    {
      "title": "Run & Compare Print Time",
      "selector": "[data-tour=\"send-gcode-btn\"]",
      "body": "Click Slice & Print to verify layer thickness visually and compare total print time and surface finish."
    }
  ]
};
