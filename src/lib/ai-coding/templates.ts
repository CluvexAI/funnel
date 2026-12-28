// Starter projects for the AI Coding Agent. Choosing a kind when a project is created writes REAL starter files into the project
// (through the runner), so a big build begins from a sound structure instead of an empty folder, and the agent is told which
// kind of project it is working in. Nothing here is sample data: each starter is a complete, minimal project that installs and
// starts with its own commands. The agent cannot run commands on the server (no npm install, no builds), so the person runs
// them after downloading the project or pushing it to GitHub; PLAN.md and docs/ARCHITECTURE.md keep a long build organised
// across many runs.

export const PROJECT_KINDS = ["blank", "website", "webapp", "mobile", "api"] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];
export const isKind = (v: unknown): v is ProjectKind => typeof v === "string" && (PROJECT_KINDS as readonly string[]).includes(v);

export interface TemplateFile { path: string; content: string }
export interface Kind { key: ProjectKind; label: string; blurb: string; /** Commands the person runs, shown in the project's README and told to the agent. */ run: string; files: (name: string) => TemplateFile[] }

const slug = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "app";
const json = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`;

const plan = (name: string, kind: string, steps: string[]): TemplateFile => ({
  path: "PLAN.md",
  content: `# ${name}: build plan

Kind: ${kind}

The agent keeps this file current. Tick a step when it is finished and add new steps as the work grows, so a build that takes many runs stays on track.

## Milestones
${steps.map((s, i) => `- [ ] ${i + 1}. ${s}`).join("\n")}

## Decisions
(Why something was built the way it was, so a later run does not undo it.)

## Open questions
(Things the person needs to answer.)
`,
});

const architecture = (name: string, layout: string): TemplateFile => ({
  path: "docs/ARCHITECTURE.md",
  content: `# ${name}: architecture

## Folder layout
${layout}

## Rules for every change
- Keep files small and named for what they do; split a file before it passes about 300 lines.
- Put each feature in its own folder or module; shared code goes in one shared place.
- Validate input where it enters the app (forms, requests), and show the person a plain error.
- Never put keys or passwords in the code; read them from environment variables and list the names in README.md.
- Update PLAN.md at the end of every task.
`,
});

const readme = (name: string, what: string, run: string): TemplateFile => ({
  path: "README.md",
  content: `# ${name}

${what}

## Run it on your computer
${run}

The project plan is in PLAN.md and the structure in docs/ARCHITECTURE.md.
`,
});

const NODE_IGNORE = "node_modules/\ndist/\n.next/\n.expo/\n.env\n.env.*\n*.log\n.DS_Store\n";

const KINDS: Kind[] = [
  {
    key: "blank",
    label: "Blank",
    blurb: "An empty project. The agent decides the structure.",
    run: "",
    files: () => [],
  },
  {
    key: "website",
    label: "Website",
    blurb: "HTML, CSS and a little JavaScript. Opens in the Preview tab straight away.",
    run: "Open index.html in a browser (no install needed).",
    files: (name) => [
      {
        path: "index.html",
        content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${name.replace(/[<>&"]/g, "")}</title>
  <meta name="description" content="Describe the page in one sentence.">
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <header class="site-header">
    <a class="brand" href="#top">${name.replace(/[<>&"]/g, "")}</a>
    <nav aria-label="Main"><a href="#features">Features</a><a href="#contact">Contact</a></nav>
  </header>
  <main id="top">
    <section class="hero">
      <h1>Say what you do in one line</h1>
      <p>Support it with one clear sentence for the person visiting.</p>
      <a class="button" href="#contact">Get in touch</a>
    </section>
    <section id="features" class="section">
      <h2>Features</h2>
      <p>Replace this with what the visitor needs to know.</p>
    </section>
    <section id="contact" class="section">
      <h2>Contact</h2>
      <p>How to reach you.</p>
    </section>
  </main>
  <footer class="site-footer">&copy; <span id="year"></span> ${name.replace(/[<>&"]/g, "")}</footer>
  <script src="script.js"></script>
</body>
</html>
`,
      },
      {
        path: "styles.css",
        content: `:root { --bg: #ffffff; --text: #16181d; --muted: #5b6270; --accent: #2563eb; --border: #e3e6ec; --max: 960px; }
* { box-sizing: border-box; }
body { margin: 0; font: 16px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--text); background: var(--bg); }
a { color: var(--accent); }
.site-header, .site-footer { display: flex; justify-content: space-between; align-items: center; gap: 1rem; max-width: var(--max); margin: 0 auto; padding: 1rem 1.25rem; }
.site-header { border-bottom: 1px solid var(--border); }
.site-header nav { display: flex; gap: 1rem; }
.brand { font-weight: 700; text-decoration: none; color: var(--text); }
.hero, .section { max-width: var(--max); margin: 0 auto; padding: 3rem 1.25rem; }
.hero h1 { font-size: clamp(2rem, 5vw, 3.25rem); line-height: 1.15; margin: 0 0 1rem; }
.hero p { color: var(--muted); max-width: 40rem; }
.button { display: inline-block; margin-top: 1rem; padding: 0.7rem 1.2rem; border-radius: 999px; background: var(--accent); color: #fff; text-decoration: none; font-weight: 600; }
.site-footer { color: var(--muted); font-size: 0.9rem; border-top: 1px solid var(--border); }
`,
      },
      { path: "script.js", content: `document.getElementById("year").textContent = new Date().getFullYear();\n` },
      readme(name, "A static website: plain HTML, CSS and JavaScript.", "Open `index.html` in a browser, or use the Preview tab here."),
      plan(name, "Website", ["Write the real page text and choose the sections", "Design the layout and colours in styles.css", "Make it work on a phone", "Add a working contact route (form service or email link)", "Check the page title, description and headings for search", "Publish it"]),
      architecture(name, "- `index.html` the page\n- `styles.css` all styles; colours and widths are variables at the top\n- `script.js` small behaviour only; no frameworks"),
    ],
  },
  {
    key: "webapp",
    label: "Web app (Next.js)",
    blurb: "Next.js + TypeScript with the App Router, for a full web application.",
    run: "npm install, then npm run dev, then open http://localhost:3000",
    files: (name) => [
      {
        path: "package.json",
        content: json({
          name: slug(name), version: "0.1.0", private: true,
          scripts: { dev: "next dev", build: "next build", start: "next start", typecheck: "tsc --noEmit" },
          dependencies: { next: "^16.5.3", react: "^19.3.1", "react-dom": "^19.3.1" },
          devDependencies: { typescript: "^5.9.0", "@types/node": "^22.0.0", "@types/react": "^19.3.4", "@types/react-dom": "^19.0.0" },
        }),
      },
      {
        path: "tsconfig.json",
        content: json({
          compilerOptions: { target: "ES2022", lib: ["dom", "dom.iterable", "esnext"], allowJs: false, skipLibCheck: true, strict: true, noEmit: true, esModuleInterop: true, module: "esnext", moduleResolution: "bundler", resolveJsonModule: true, isolatedModules: true, jsx: "preserve", incremental: true, plugins: [{ name: "next" }], paths: { "@/*": ["./src/*"] } },
          include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
          exclude: ["node_modules"],
        }),
      },
      { path: "next.config.ts", content: `import type { NextConfig } from "next";\n\nconst config: NextConfig = {};\n\nexport default config;\n` },
      {
        path: "src/app/layout.tsx",
        content: `import type { Metadata } from "next";\nimport "./globals.css";\n\nexport const metadata: Metadata = { title: "${name.replace(/["\\]/g, "")}", description: "Describe the app in one sentence." };\n\nexport default function RootLayout({ children }: { children: React.ReactNode }) {\n  return (\n    <html lang="en">\n      <body>{children}</body>\n    </html>\n  );\n}\n`,
      },
      { path: "src/app/page.tsx", content: `export default function Home() {\n  return (\n    <main className="page">\n      <h1>${name.replace(/[<>{}&"]/g, "")}</h1>\n      <p>The app starts here. Ask the agent to build the first feature from PLAN.md.</p>\n    </main>\n  );\n}\n` },
      { path: "src/app/globals.css", content: `:root { --bg: #ffffff; --text: #16181d; --muted: #5b6270; --accent: #2563eb; }\n* { box-sizing: border-box; }\nbody { margin: 0; font: 16px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--text); background: var(--bg); }\n.page { max-width: 960px; margin: 0 auto; padding: 3rem 1.25rem; }\n.page p { color: var(--muted); }\n` },
      { path: ".gitignore", content: NODE_IGNORE },
      readme(name, "A Next.js web application written in TypeScript (App Router).", "1. `npm install`\n2. `npm run dev`\n3. Open http://localhost:3000\n\nBefore sharing a change: `npm run typecheck` and `npm run build`."),
      plan(name, "Web app (Next.js + TypeScript)", ["Write the list of screens and what each one does in docs/ARCHITECTURE.md", "Design the data the app stores", "Build the layout, navigation and sign-in", "Build the first feature end to end", "Add the remaining features one at a time", "Add error and empty states to every screen", "Test the main flows and fix what breaks", "Prepare environment variables and deploy"]),
      architecture(name, "- `src/app/` routes and layouts (one folder per route)\n- `src/components/` shared interface pieces\n- `src/lib/` data access and business rules, with no interface code\n- `public/` images and static files"),
    ],
  },
  {
    key: "mobile",
    label: "Mobile app (Expo)",
    blurb: "React Native with Expo and TypeScript. One codebase for iPhone and Android.",
    run: "npm install, then npx expo start, then scan the code with the Expo Go app",
    files: (name) => [
      {
        path: "package.json",
        content: json({
          name: slug(name), version: "1.0.0", main: "index.ts",
          scripts: { start: "expo start", android: "expo start --android", ios: "expo start --ios", web: "expo start --web", typecheck: "tsc --noEmit" },
          dependencies: { expo: "~58.1.5", "expo-status-bar": "~58.0.6", react: "19.3.0", "react-native": "0.88.2" },
          devDependencies: { typescript: "^5.9.0", "@types/react": "^19.3.4" },
          private: true,
        }),
      },
      { path: "app.json", content: json({ expo: { name: name.slice(0, 60), slug: slug(name), version: "1.0.0", orientation: "portrait", userInterfaceStyle: "automatic", ios: { supportsTablet: true }, android: {}, web: {} } }) },
      { path: "tsconfig.json", content: json({ extends: "expo/tsconfig.base", compilerOptions: { strict: true } }) },
      { path: "index.ts", content: `import { registerRootComponent } from "expo";\n\nimport App from "./App";\n\nregisterRootComponent(App);\n` },
      {
        path: "App.tsx",
        content: `import { StatusBar } from "expo-status-bar";\nimport { StyleSheet, Text, View } from "react-native";\n\nexport default function App() {\n  return (\n    <View style={styles.container}>\n      <Text style={styles.title}>${name.replace(/[<>{}&"`\\$]/g, "")}</Text>\n      <Text style={styles.text}>The app starts here. Ask the agent to build the first screen from PLAN.md.</Text>\n      <StatusBar style="auto" />\n    </View>\n  );\n}\n\nconst styles = StyleSheet.create({\n  container: { flex: 1, backgroundColor: "#ffffff", alignItems: "center", justifyContent: "center", padding: 24 },\n  title: { fontSize: 28, fontWeight: "700", marginBottom: 8 },\n  text: { fontSize: 16, color: "#5b6270", textAlign: "center" },\n});\n`,
      },
      { path: ".gitignore", content: NODE_IGNORE },
      readme(name, "A mobile app for iPhone and Android, built with Expo (React Native) and TypeScript.", "1. `npm install`\n2. `npx expo install --fix` (makes every package match the Expo version)\n3. `npx expo start`\n4. Scan the QR code with the Expo Go app on your phone\n\nTo publish to the stores, use EAS Build (`npx eas-cli build`)."),
      plan(name, "Mobile app (Expo / React Native + TypeScript)", ["List the screens and the main journey in docs/ARCHITECTURE.md", "Design the data the app stores and where it lives", "Set up navigation between screens", "Build the first screen end to end", "Build the remaining screens one at a time", "Handle no network, loading and errors on every screen", "Test on a real phone with Expo Go", "Prepare icons, splash screen and store text", "Build with EAS and submit to the stores"]),
      architecture(name, "- `App.tsx` the root component\n- `src/screens/` one file per screen\n- `src/components/` shared pieces\n- `src/lib/` data access and business rules, with no interface code\n- `assets/` images and fonts"),
    ],
  },
  {
    key: "api",
    label: "API / backend (Node)",
    blurb: "A Node.js server with Express and TypeScript, for an API or backend service.",
    run: "npm install, then npm run dev, then open http://localhost:3000/health",
    files: (name) => [
      {
        path: "package.json",
        content: json({
          name: slug(name), version: "0.1.0", private: true, type: "module",
          scripts: { dev: "tsx watch src/index.ts", build: "tsc", start: "node dist/index.js", typecheck: "tsc --noEmit" },
          dependencies: { express: "^5.3.0" },
          devDependencies: { typescript: "^5.9.0", tsx: "^4.23.16", "@types/express": "^5.0.6", "@types/node": "^22.0.0" },
        }),
      },
      {
        path: "tsconfig.json",
        content: json({ compilerOptions: { target: "ES2022", module: "NodeNext", moduleResolution: "NodeNext", outDir: "dist", rootDir: "src", strict: true, esModuleInterop: true, skipLibCheck: true }, include: ["src"] }),
      },
      {
        path: "src/index.ts",
        content: `import express from "express";\n\nconst app = express();\napp.use(express.json({ limit: "100kb" }));\n\napp.get("/health", (_req, res) => {\n  res.json({ ok: true });\n});\n\n// Add routes above this line, one file per feature under src/routes/\n\napp.use((_req, res) => {\n  res.status(404).json({ error: "Not found" });\n});\n\napp.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {\n  console.error(error);\n  res.status(500).json({ error: "Something went wrong" });\n});\n\nconst port = Number(process.env.PORT) || 3000;\napp.listen(port, () => console.log(\`Listening on http://localhost:\${port}\`));\n`,
      },
      { path: ".gitignore", content: NODE_IGNORE },
      readme(name, "A backend service written in TypeScript with Express.", "1. `npm install`\n2. `npm run dev`\n3. Open http://localhost:3000/health\n\nEnvironment variables: `PORT` (default 3000). List every new variable here."),
      plan(name, "API / backend (Node + Express + TypeScript)", ["List the endpoints and what each one takes and returns in docs/ARCHITECTURE.md", "Design the data the service stores", "Choose and connect the database", "Build the first endpoint end to end with input checks", "Add sign-in and permissions", "Build the remaining endpoints one at a time", "Add tests for the main flows", "Add logging and a deploy setup"]),
      architecture(name, "- `src/index.ts` starts the server and mounts routes\n- `src/routes/` one file per feature\n- `src/lib/` data access and business rules, with no request or response code\n- `dist/` build output (not committed)"),
    ],
  },
];

export const kindsList = (): { key: ProjectKind; label: string; blurb: string }[] => KINDS.map(({ key, label, blurb }) => ({ key, label, blurb }));
export const kindOf = (key: ProjectKind | undefined): Kind => KINDS.find((k) => k.key === key) ?? KINDS[0];

/** The starter files for a kind. */
export const templateFiles = (key: ProjectKind, projectName: string): TemplateFile[] => kindOf(key).files(projectName.replace(/[\r\n]+/g, " ").slice(0, 60));

/**
 * What the agent is told about the project, put in front of each request. Empty for a blank project.
 * `commands`: this run may use the sandbox, so the agent is told to install, build and test; otherwise it is told it cannot.
 */
export function kindNote(key: ProjectKind | undefined, opts: { commands?: boolean } = {}): string {
  const k = kindOf(key);
  if (k.key === "blank") return "";
  return [
    `[Project: ${k.label}. It started from a standard layout. Follow docs/ARCHITECTURE.md and keep PLAN.md current: tick finished steps and add new ones.`,
    opts.commands
      ? "If you have the sandbox run tool (mcp__sandbox__run), use it to install packages, then type-check, build and test before you finish, and fix what fails. It runs in an isolated container: it has no access to the person's computer. If you do not have that tool, you cannot run commands, so write complete, correct code and check it by reading it again."
      : "You cannot run commands here (no installs, builds or tests), so write complete, correct code and check it by reading it again.",
    `When you finish, tell the person the commands to run on their computer${k.run ? ` (${k.run})` : ""}.]`,
  ].join(" ");
}

export interface SeedResult { ok: boolean; written: number; error?: string }

/** Write the starter files with the given writer (the runner). Stops at the first failure; an existing file is never overwritten. */
export async function seedProject(key: ProjectKind, projectName: string, write: (file: TemplateFile) => Promise<{ ok: boolean; error?: string }>): Promise<SeedResult> {
  let written = 0;
  for (const file of templateFiles(key, projectName)) {
    const r = await write(file);
    if (!r.ok) return { ok: false, written, error: r.error ?? "The starter files could not be written." };
    written += 1;
  }
  return { ok: true, written };
}
