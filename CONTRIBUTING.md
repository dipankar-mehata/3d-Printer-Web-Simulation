# Contributing

Thank you for contributing to the **3D Printing Virtual Lab**!

## Core Project Rules

1. **Pure HTML5, CSS3, and Vanilla JavaScript Only**
   - Allowed source files: `.html`, `.css`, `.js` (ES6+ Modules & Web Workers).
   - Do **not** introduce TypeScript, React/JSX, CSS preprocessors, Rust/C++/Python source, or bundler build steps (`vite`, `webpack`, `esbuild`, etc.).
2. **Strict Permissive Licensing Only**
   - Allowed dependency licenses: `MIT`, `Apache-2.0`, `BSD`, `ISC`, `BSL-1.0`.
   - Do **not** add `GPL`/`AGPL` dependencies (e.g., CuraEngine, PrusaSlicer, OrcaSlicer) or `JSZip` (use `fflate`, MIT).
3. **Standalone Lab Isolation**
   - Every folder under `labs/` must remain self-contained with zero `../` references escaping that lab folder.
   - Keep lab simulations interactive without adding theory essays inside lab UIs.
4. **GPU Memory Discipline**
   - Explicitly `.dispose()` replaced `BufferGeometry`, `Material`, `InstancedMesh`, and `CanvasTexture` objects.

## Local Verification Before Opening a PR

Run the same checks enforced by GitHub Actions CI:

```bash
node -e '
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
let errors = 0;
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== "vendor") walk(p); }
    else if (e.name.endsWith(".js")) {
      const args = e.name === "lab-config.js" ? ["--check", p] : ["--input-type=module", "--check"];
      try { execFileSync("node", args, e.name === "lab-config.js" ? { stdio: "pipe" } : { input: fs.readFileSync(p), stdio: "pipe" }); }
      catch (err) { console.error(p, err.stderr?.toString()); errors++; }
    }
  }
};
walk("3d-printing-vlab/js");
for (const d of fs.readdirSync("labs")) if (fs.statSync(path.join("labs", d)).isDirectory()) walk(path.join("labs", d, "js"));
if (errors) process.exit(1);
console.log("All JS syntax checks passed!");
'
```

Also verify the app visually on a local HTTP server (`python3 -m http.server 8080`) with zero browser console errors before submitting your pull request.

## License

By submitting a pull request, you agree that your contributions will be licensed under the repository's [MIT License](./LICENSE).
