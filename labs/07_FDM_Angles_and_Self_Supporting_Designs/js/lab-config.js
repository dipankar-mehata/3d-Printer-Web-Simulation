window.LAB_CONFIG = {
  "id": "07_FDM_Angles_and_Self_Supporting_Designs",
  "title": "Lab 07 — FDM Angles & Self-Supporting Designs",
  "printer": "fdm",
  "constructionMode": false,
  "allowUnsupportedDemo": true,
  "defaultSampleId": "sloped-gauge",
  "models": [
    "sloped-gauge",
    "overhang-90-block",
    "chamfered-45-block",
    "round-hole-block",
    "teardrop-hole-block"
  ],
  "controls": [
    "import",
    "orientation",
    "material",
    "supports"
  ],
  "tutorialSteps": [
    {
      "title": "Compare DfAM Parts",
      "selector": "[data-tour=\"source-tabs\"]",
      "body": "Compare 90° Overhang vs 45° Chamfered Block and Round vs Teardrop Horizontal Holes, or import your own .stl."
    },
    {
      "title": "Rotate Angle & Overhang Highlight",
      "selector": "[data-tour=\"orientation-card\"]",
      "body": "Rotate X/Y/Z orientation to reduce red overhang areas and adjust the highlight angle threshold (25°–75°)."
    },
    {
      "title": "Test Without or With Supports",
      "selector": "[data-tour=\"supports-card\"]",
      "body": "This lab allows printing with Supports OFF to observe overhang drooping past 45°, or toggle ON to protect overhangs."
    },
    {
      "title": "Print & Inspect Underside Quality",
      "selector": "[data-tour=\"send-gcode-btn\"]",
      "body": "Run the print and check the End Result Analysis card to compare quality scores."
    }
  ]
};
