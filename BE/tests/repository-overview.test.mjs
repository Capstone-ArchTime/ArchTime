import test from "node:test";
import assert from "node:assert/strict";
import { aboutOf, filesToRead, readmeAbout, languageOf, languagesOf, licenseOf, parseContributors, parseTree, repositoryOverview, technologiesOf } from "../src/domain/mining/repositoryOverview.ts";
import { projectMetadataView } from "../src/application/services/metadataView.ts";

const file = (path, bytes = 100) => ({ path, bytes });
const names = (list) => list.map((t) => t.name);

test("the tree is read with sizes and odd paths; links and submodules are left out", () => {
  const id = "a".repeat(40);
  const raw = [`100644 blob ${id}    1200\tsrc/a b.ts`, `100755 blob ${id}       5\trun.sh`, `120000 blob ${id}      10\tlink.ts`, `160000 commit ${id}       -\tsub`, ""].join("\0");
  assert.deepEqual(parseTree(raw), [file("src/a b.ts", 1200), file("run.sh", 5)]);
  assert.deepEqual(parseTree(""), []);
});

test("languages are ranked by file size, without documents, data, generated or copied files", () => {
  const rows = languagesOf([file("a.ts", 700), file("b.tsx", 100), file("c.js", 150), file("s.css", 50), file("README.md", 9000), file("data.json", 9000),
    file("node_modules/x.js", 9000), file("docs/site.js", 9000), file("lib/x.min.js", 9000), file("types.d.ts", 9000), file("empty.py", 0)]);
  assert.deepEqual(rows, [{ language: "TypeScript", bytes: 800, files: 2 }, { language: "JavaScript", bytes: 150, files: 1 }, { language: "CSS", bytes: 50, files: 1 }]);
  assert.equal(languageOf("api/Dockerfile"), "Dockerfile");
  assert.equal(languageOf(".gitignore"), null);
  assert.equal(languageOf("x.constructor"), null, "an extension that is a property of every object is not a language");
});

test("technologies come from the manifests of every part of the repository and from its files", () => {
  const manifests = new Map([
    ["FE/package.json", JSON.stringify({ dependencies: { react: "19", "react-dom": "19" }, devDependencies: { vite: "8" } })],
    ["BE/package.json", JSON.stringify({ dependencies: { express: "5", mongoose: "9", mongodb: "7" } })],
    ["svc/pom.xml", "<artifactId>spring-boot-starter-web</artifactId><artifactId>postgresql</artifactId><artifactId>junit-jupiter</artifactId>"],
    ["bad/package.json", "{ not json"],
  ]);
  const found = technologiesOf(["FE/package.json", "svc/pom.xml", "BE/Dockerfile", ".github/workflows/ci.yml", "node_modules/x/Dockerfile"], manifests);
  assert.deepEqual(names(found), ["React", "Express", "Spring Boot", "MongoDB", "PostgreSQL", "JUnit", "Vite", "Docker", "GitHub Actions", "Maven"]);
  assert.deepEqual(names(technologiesOf(["node_modules/x/Dockerfile"], new Map())), []);
});

test("only a bounded set of small files is asked for", () => {
  const many = Array.from({ length: 40 }, (_, i) => file(`p${String(i).padStart(2, "0")}/package.json`));
  const wanted = filesToRead([...many, file("package.json"), file("huge/pom.xml", 9_000_000), file("a/b/c/d/package.json"), file("node_modules/a/package.json"), file("LICENSE"), file("README.md"), file("docs/README.md")]);
  assert.equal(wanted.manifests.length, 20);
  assert.equal(wanted.manifests[0], "package.json", "the root first");
  assert.ok(!wanted.manifests.some((p) => /huge|node_modules|a\/b\/c/.test(p)));
  assert.deepEqual([wanted.license, wanted.readme], ["LICENSE", "README.md"]);
});

test("a licence is recognised from its text, else from the manifest, and is never guessed", () => {
  const none = new Map();
  assert.equal(licenseOf("Copyright 2024 X\n\nPermission is hereby granted, free of charge, to any person\nobtaining a copy of this software", none), "MIT");
  assert.equal(licenseOf("   Apache License\n   Version 2.0, January 2004", none), "Apache-2.0");
  assert.equal(licenseOf("GNU LESSER GENERAL PUBLIC LICENSE\nVersion 3 ... GNU General Public License version 3", none), "LGPL");
  assert.equal(licenseOf("You may look but not touch.", none), "other");
  assert.equal(licenseOf(null, new Map([["package.json", '{"license":"ISC"}']])), "ISC");
  assert.equal(licenseOf(null, new Map([["package.json", '{"license":"UNLICENSED"}']])), null);
  assert.equal(licenseOf(null, none), null);
});

test("the README's first paragraph is read as plain text", () => {
  const readme = "# Shop\r\n\r\n[![CI](https://x/y.svg)](https://x)\r\n\r\n```sh\nnpm install the whole thing please\n```\r\n\r\n**Shop** sells [fresh food](https://shop.example) to\r\nrestaurants & homes.\r\n\r\n## More\r\n";
  assert.equal(readmeAbout(readme), "Shop sells fresh food to restaurants & homes.");
  assert.equal(readmeAbout("# Title\n\n- one item of a list\n- another item of a list\n"), null);
  const long = readmeAbout(`${"word ".repeat(200)}end`);
  assert.ok(long.length <= 281 && long.endsWith("word…"));
  assert.equal(readmeAbout(null), null);
  assert.equal(readmeAbout("> [!IMPORTANT] Get our paid support for this library\n\n[Read the announcement of the new release](https://x) now\n\nA client for the browser and the server.\n"),
    "A client for the browser and the server.", "a notice or an advertisement is not what the project is");
});

test("the manifest's own description comes before the README", () => {
  const readme = "A client for the browser and the server.";
  assert.deepEqual(aboutOf(readme, new Map([["package.json", '{"description":"Promise based HTTP client"}']])), { text: "Promise based HTTP client", from: "package.json" });
  assert.deepEqual(aboutOf(readme, new Map([["package.json", '{"description":""}']])), { text: readme, from: "README" });
  assert.equal(aboutOf(null, new Map()), null);
});

test("what only the tests or the documentation use is not what the repository is built with", () => {
  const pkg = JSON.stringify({ dependencies: { redis: "5" }, devDependencies: { express: "5", vitest: "4", tailwindcss: "4" }, peerDependencies: { react: "19" } });
  assert.deepEqual(names(technologiesOf([], new Map([["package.json", pkg]]))), ["React", "Tailwind CSS", "Redis", "Vitest"]);
  assert.deepEqual(filesToRead([file("docs/package.json"), file("examples/a/package.json"), file("app/package.json")]).manifests, ["app/package.json"]);
});

test("contributors are counted by name, without bots or addresses", () => {
  assert.deepEqual(parseContributors("   120\tMai Lan\n    30\tdependabot[bot]\n     7\tbao@mail.example\n"), { count: 2, top: [{ name: "Mai Lan", commits: 120 }, { name: "bao", commits: 7 }] });
  assert.deepEqual(parseContributors(""), { count: 0, top: [] });
});

test("an empty repository has an overview with nothing in it", () => {
  const o = repositoryOverview({ files: [], manifests: new Map(), license: null, readme: null, contributors: { count: 0, top: [] }, tags: 0, latestTag: null, branch: "main" });
  assert.deepEqual([o.languages, o.files, o.bytes, o.technologies, o.license, o.about], [[], 0, 0, [], null, null]);
});

test("someone who only administers the workspace does not see it (BR-ACC-12)", () => {
  assert.deepEqual(projectMetadataView({ id: "p", name: "Shop", overview: { about: "secret" } }), { id: "p", name: "Shop" });
});
