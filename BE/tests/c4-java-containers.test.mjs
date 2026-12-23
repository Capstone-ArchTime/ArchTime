// C4 containers of Java repositories: what a build module starts, the routes its server declares and the stores it uses,
// read from source text. Fixtures are small in-memory repositories; nothing is compiled, built or fetched.
import test from "node:test";
import assert from "node:assert/strict";
import { factsFromTexts, selectFiles } from "../src/infrastructure/c4/repositoryFacts.ts";
import { analyzeFacts } from "../src/infrastructure/c4/analyze.ts";
import { FeatureFlowService } from "../src/infrastructure/c4/FeatureFlowService.ts";
import { readGradle, readPom, xmlNodes } from "../src/infrastructure/c4/javaFacts.ts";

const src = (...lines) => lines.join("\n");
function analyse(files) {
  const { read, limitations } = selectFiles(Object.keys(files).sort().map((path) => ({ path, size: files[path].length })));
  const { facts, index } = factsFromTexts(Object.keys(files), new Map(read.map((f) => [f, files[f]])), limitations);
  return analyzeFacts(facts, index, { system: { name: "Fixture" }, snapshot: { fullHash: "a".repeat(40), hash: "aaaaaaa" }, generatedAt: "2026-12-23T00:00:00.000Z", componentsAvailable: true });
}
const apps = (run) => run.detection.containers.map((c) => `${c.id} ${c.key ?? c.kind} ${c.confidence}`);
const rel = (run, source, target) => run.view.relationships.find((r) => r.source === source && r.target === target);
const owner = (run, file) => { const o = run.detection.owners.get(file); return o && ("container" in o ? o.container : `none:${o.none}`); };
const routes = (run, id) => new Map(run.serverRoutes).get(id).map((r) => `${r.method} ${r.path} ${r.handler}`);

const pom = (artifact, deps = "", extra = "") => `<?xml version="1.0"?>\n<project>\n<parent><groupId>p</groupId><artifactId>parent</artifactId></parent>\n<artifactId>${artifact}</artifactId>\n${extra}\n<dependencies>\n${deps}\n</dependencies>\n</project>\n`;
const dep = (group, artifact, scope) => `<dependency><groupId>${group}</groupId><artifactId>${artifact}</artifactId>${scope ? `<scope>${scope}</scope>` : ""}</dependency>`;

// ── A React client and a Spring Boot server on MySQL ────────────────────────────────────────────────────────────────

const S = "server/src/main/java/com/shop/";
const FULLSTACK = {
  "client/package.json": JSON.stringify({ name: "client", dependencies: { react: "^19", "react-dom": "^19" }, devDependencies: { vite: "^6" } }, null, 2),
  "client/src/main.tsx": src('import { createRoot } from "react-dom/client";', 'import App from "./App";', 'createRoot(document.getElementById("root")!).render(<App />);'),
  "client/src/App.tsx": src(
    "export default function App({ id }: { id: string }) {", '  fetch("http://localhost:9090/api/orders");', "  fetch(`http://localhost:9090/api/orders/${id}`);",
    '  fetch("http://localhost:9090/api/orders", { method: "POST" });', '  fetch("http://localhost:9090/api/orders/recent");', "  return null;", "}"),
  "server/pom.xml": pom("shop-server", dep("org.springframework.boot", "spring-boot-starter-web") + "\n" + dep("com.mysql", "mysql-connector-j") + "\n" + dep("com.h2database", "h2", "test")),
  "server/src/main/resources/application.yml": src("server:", "  port: ${PORT:9090}", "  servlet:", "    context-path: /api", "spring:", "  datasource:", "    url: jdbc:mysql://db.internal:3306/shop?user=root", "    password: hunter2"),
  [`${S}ShopApplication.java`]: src("package com.shop;", "import org.springframework.boot.SpringApplication;", "import org.springframework.boot.autoconfigure.SpringBootApplication;", "@SpringBootApplication", "public class ShopApplication {", "  public static void main(String[] args) { SpringApplication.run(ShopApplication.class, args); }", "}"),
  [`${S}order/OrderController.java`]: src(
    "package com.shop.order;", "import org.springframework.web.bind.annotation.*;", "/** Not a route: @GetMapping(\"/comment\") */",
    "@RestController", "@RequestMapping(OrderController.BASE)", "public class OrderController {", '  static final String BASE = "/orders";', "  private final OrderService service;",
    "  @GetMapping public List<Order> list() { return service.all(); }",
    '  @GetMapping("/{id:\\\\d+}") public Order one(@PathVariable("id") long id) { return service.one(id); }',
    '  @GetMapping(value = "/recent", produces = "application/json") public List<Order> recent() { return null; }',
    '  @PostMapping @PreAuthorize("hasRole(\'USER\')") public Order add(@Valid @RequestBody Order order) { return order; }',
    '  @RequestMapping(path = {"/a", "/b"}, method = {RequestMethod.PUT}) public void both() {}',
    "  @GetMapping(Unknown.PATH) public void hidden() {}", "}"),
  [`${S}order/OrderService.java`]: src("package com.shop.order;", "import org.springframework.stereotype.Service;", "@Service", "class OrderService { OrderRepository repo; }"),
  [`${S}order/OrderRepository.java`]: src("package com.shop.order;", "import org.springframework.data.jpa.repository.JpaRepository;", "interface OrderRepository extends JpaRepository<Order, Long> {}"),
  [`${S}order/Order.java`]: src("package com.shop.order;", "import jakarta.persistence.Entity;", "@Entity", "public class Order {}"),
  "server/src/test/java/com/shop/ShopTest.java": src("package com.shop;", "class ShopTest { ShopApplication app; }"),
};

test("a React client and a Spring Boot server are two containers, joined by the calls that fit the server's routes", () => {
  const run = analyse(FULLSTACK);
  assert.deepEqual(apps(run), ["web-app-client web-app high", "api-server api high"]);
  assert.deepEqual(routes(run, "api-server"), [
    "GET /api/orders OrderController.list", "POST /api/orders OrderController.add", "PUT /api/orders/a OrderController.both", "PUT /api/orders/b OrderController.both",
    "GET /api/orders/recent OrderController.recent", "GET /api/orders/:id OrderController.one",
  ], "literals before parameters, as Spring matches them; comments and parameter annotations are not read as routes");
  assert.ok(run.view.limitations.some((l) => /^api-server: routes-without-known-prefix \(1 /.test(l)), "a path from an unknown constant is counted, not guessed");
  const http = rel(run, "web-app-client", "api-server");
  assert.equal(http.targetCheck.status, "agrees", "the port is the default of application.yml");
  assert.equal(http.metrics.find((m) => m.key === "endpoints").value, 4);
  assert.equal(owner(run, `${S}order/OrderService.java`), "api-server");
  assert.equal(owner(run, "server/src/test/java/com/shop/ShopTest.java"), "none:test");
});

test("the database is the one the configuration names, used through JPA; only the kind of its URL is kept", () => {
  const run = analyse(FULLSTACK);
  const line = rel(run, "api-server", "store-mysql");
  assert.equal(line.confidence, "high");
  assert.deepEqual(line.confidenceReasons, [{ code: "configured", value: 1 }]);
  assert.deepEqual(run.view.elements.filter((e) => e.kind === "datastore").map((e) => e.id), ["store-mysql"], "no unnamed SQL database beside it, and no H2 of the tests");
  assert.doesNotMatch(JSON.stringify([run.view, run.evidence, run.files]), /hunter2|db\.internal|user=/);
  // The same driver and configuration without code that talks to a database make no store.
  const { [`${S}order/OrderRepository.java`]: _r, [`${S}order/Order.java`]: _o, ...rest } = FULLSTACK;
  assert.equal(analyse(rest).view.elements.some((e) => e.kind === "datastore"), false);
});

test("the files keep their imports with lines, types of the same package included", () => {
  const files = new Map(analyse(FULLSTACK).files.map((f) => [f.path, f]));
  assert.deepEqual(files.get(`${S}order/OrderService.java`).imports, [{ to: `${S}order/OrderRepository.java`, line: 4, typeOnly: false }]);
  assert.equal(files.get(`${S}order/OrderService.java`).lines, 4);
});

// ── Programs, libraries, servlets ───────────────────────────────────────────────────────────────────────────────────

test("a Gradle program with windows is a desktop application, started by the class the build names", () => {
  const run = analyse({
    "build.gradle": src("plugins { id 'application' }", "// mainClassName = 'app.Old'", "mainClassName = 'app.Start'", "dependencies {", "  implementation 'org.postgresql:postgresql:42.7.4'", "}"),
    "src/main/java/app/Start.java": src("package app;", "public class Start { public static void main(String[] args) { new Window(); } }"),
    "src/main/java/app/Tool.java": src("package app;", "public class Tool { public static void main(String... args) {} }"),
    "src/main/java/app/Window.java": src("package app;", "import javax.swing.JFrame;", "import java.sql.Connection;", "class Window extends JFrame { Connection c; }"),
    "src/jmh/java/app/Bench.java": src("package app;", "class Bench { Window w; }"),
  });
  assert.deepEqual(apps(run), ["app-root desktop-app high"]);
  assert.deepEqual(run.detection.containers[0].entries, ["src/main/java/app/Start.java"]);
  assert.equal(run.view.elements[0].name, "Desktop Application");
  assert.deepEqual(run.view.elements[0].technology, ["Java", "Swing"]);
  assert.equal(rel(run, "app-root", "store-postgresql").confidence, "medium", "a driver in the build and java.sql in the code, no connection seen");
  assert.equal(owner(run, "src/jmh/java/app/Bench.java"), "none:tooling");
});

test("a library is not a container, even with a small utility that has a main method", () => {
  const files = { "pom.xml": pom("lib") };
  for (let i = 0; i < 20; i++) files[`src/main/java/lib/Part${i}.java`] = `package lib;\npublic class Part${i} {}`;
  const bare = analyse(files);
  assert.deepEqual([bare.view.elements, bare.view.limitations[0]], [[], "no-application-container"]);
  const util = analyse({ ...files, "src/main/java/lib/CheckApp.java": "package lib;\npublic class CheckApp { public static void main(String[] a) { new Part1(); } }" });
  assert.deepEqual(util.detection.containers, []);
  assert.match(util.detection.packages[0].reason, /uses few of its files/);
});

test("a servlet application: classes and paths of web.xml, methods the servlet has or inherits", () => {
  const run = analyse({
    "build.xml": '<project name="site"><target name="dist"><war destfile="site.war"/></target></project>',
    "web/WEB-INF/web.xml": src("<web-app>", "<servlet><servlet-name>login</servlet-name><servlet-class>site.LoginServlet</servlet-class></servlet>",
      "<!-- <servlet><servlet-name>old</servlet-name><servlet-class>site.Old</servlet-class></servlet> -->",
      "<servlet-mapping><servlet-name>login</servlet-name><url-pattern>/login</url-pattern></servlet-mapping>", "</web-app>"),
    "src/site/LoginServlet.java": src("package site;", "public class LoginServlet extends BaseServlet {}"),
    "src/site/BaseServlet.java": src("package site;", "import javax.servlet.http.HttpServlet;", "abstract class BaseServlet extends HttpServlet {", "  protected void doGet(Object q, Object r) {}", "}"),
    "src/site/PingServlet.java": src("package site;", "import javax.servlet.annotation.WebServlet;", '@WebServlet(urlPatterns = {"/ping"})', "public class PingServlet extends BaseServlet { public void doPost(Object q, Object r) {} }"),
  });
  assert.deepEqual(apps(run), ["api-root server-app high"]);
  assert.deepEqual(routes(run, "api-root"), ["GET /login LoginServlet.doGet", "POST /ping PingServlet.doPost"]);
});

test("JAX-RS resources under an application path", () => {
  const run = analyse({
    "pom.xml": pom("rest", "", "<packaging>war</packaging>"),
    "src/main/java/r/App.java": src("package r;", "import jakarta.ws.rs.*;", '@ApplicationPath("v1") public class App {}'),
    "src/main/java/r/Books.java": src("package r;", "import jakarta.ws.rs.*;", '@Path("books") public class Books {', "  @GET public String all() { return null; }", '  @DELETE @Path("{isbn}") public void drop(@PathParam("isbn") String isbn) {}', "}"),
  });
  assert.deepEqual(routes(run, "api-root"), ["GET /v1/books Books.all", "DELETE /v1/books/:isbn Books.drop"]);
});

// ── Several modules ─────────────────────────────────────────────────────────────────────────────────────────────────

test("modules: a library belongs to the one service that depends on it, to none when two do; a queue consumer is a worker", () => {
  const boot = (pkg, name) => src(`package ${pkg};`, "import org.springframework.boot.autoconfigure.SpringBootApplication;", "@SpringBootApplication", `public class ${name} { public static void main(String[] a) {} }`);
  const project = (...ids) => `dependencies {\n${ids.map((i) => `  implementation project(':${i}')`).join("\n")}\n}`;
  const run = analyse({
    "settings.gradle": "rootProject.name = 'shop'\ninclude 'orders', 'mailer',\n  'orders-core'\ninclude ':common'\n",
    "orders/build.gradle": `${project("orders-core", "common")}\ndependencies { implementation 'org.springframework.boot:spring-boot-starter-web:3.4.0' }`,
    "mailer/build.gradle": project("common"),
    "orders/src/main/java/o/OrdersApplication.java": boot("o", "OrdersApplication"),
    "mailer/src/main/java/m/MailerApplication.java": boot("m", "MailerApplication"),
    "mailer/src/main/java/m/Listener.java": src("package m;", "import org.springframework.kafka.annotation.KafkaListener;", "import c.Text;", 'class Listener { @KafkaListener(topics = "mail") void on(Text t) {} }'),
    "orders-core/src/main/java/oc/Order.java": "package oc;\npublic class Order {}",
    "common/src/main/java/c/Text.java": "package c;\npublic class Text {}",
  });
  assert.deepEqual(apps(run), ["worker-mailer worker high", "api-orders server-app high"]);
  assert.equal(owner(run, "orders-core/src/main/java/oc/Order.java"), "api-orders");
  assert.equal(owner(run, "common/src/main/java/c/Text.java"), "none:library");
  assert.deepEqual(run.detection.shared.get("worker-mailer"), ["common/src/main/java/c/Text.java"]);
});

test("two servers of one kind, one Java and one Node, are told apart by name and id", () => {
  const { "client/package.json": _p, "client/src/main.tsx": _m, "client/src/App.tsx": _a, ...java } = FULLSTACK;
  const run = analyse({
    ...Object.fromEntries(Object.entries(java).map(([f, t]) => [f.replace("server/", ""), t])),
    "package.json": JSON.stringify({ name: "gateway", dependencies: { express: "^5" } }),
    "index.js": 'const express = require("express");\nconst app = express();\napp.get("/health", (q, r) => r.json({}));\napp.listen(3000);\n',
  });
  assert.deepEqual(run.detection.containers.map((c) => [c.id, c.name]), [["api-root", "Backend API (gateway)"], ["api-root-java", "Backend API (shop-server)"]]);
  assert.equal(owner(run, "index.js"), "api-root");
  assert.equal(owner(run, "src/main/java/com/shop/ShopApplication.java"), "api-root-java");
  assert.ok(run.view.limitations.some((l) => l.startsWith("java-http-clients-known")));
});

test("Java files leave the reading of a JavaScript project as it was", () => {
  const js = Object.fromEntries(Object.entries(FULLSTACK).filter(([f]) => f.startsWith("client/")));
  const alone = analyse(js), beside = analyse({ ...js, "tools/Gen.java": "class Gen {}" });
  assert.deepEqual(beside.view.elements, alone.view.elements);
  assert.deepEqual(beside.view.relationships, alone.view.relationships);
});

test("a route in a language that is not followed is listed as an entry; its flow says so instead of drawing nothing", async () => {
  const route = { method: "GET", path: "/api/orders", file: "server/OrderController.scala", line: 9, handler: "OrderController.list" };
  const source = { snapshotId: "s", fullHash: "a".repeat(40), dir: ".", files: [route.file], routes: [route], componentOf: new Map(), neighbours: [] };
  const flows = new FeatureFlowService({ flowSource: async () => source });
  const { data } = await flows.entrypoints("p", "api-server", "s");
  assert.deepEqual(data.entries.map((e) => `${e.method} ${e.path}`), ["GET /api/orders"]);
  assert.deepEqual(await flows.flow("p", "api-server", data.entries[0].id, "s"), { status: "unavailable", reason: "flow-language-not-read" });
});

// ── Kotlin, and servers calling servers ─────────────────────────────────────────────────────────────────────────────

const boot = (name, ...deps) => pom(name, [dep("org.springframework.boot", "spring-boot-starter-web"), ...deps].join("\n"));
const start = (pkg, marks = "") => src(`package ${pkg};`, "import org.springframework.boot.SpringApplication;", "import org.springframework.boot.autoconfigure.SpringBootApplication;", `@SpringBootApplication ${marks}`, "public class App { public static void main(String[] a) { SpringApplication.run(App.class, a); } }");

test("Kotlin: a Spring server and a Ktor server, their routes and their stores", () => {
  const spring = analyse({
    "build.gradle.kts": src("plugins { kotlin(\"jvm\") }", "dependencies {", '  implementation("org.springframework.boot:spring-boot-starter-web")', '  implementation("org.springframework.boot:spring-boot-starter-data-mongodb")', "}"),
    "src/main/resources/application.properties": "spring.data.mongodb.uri=mongodb://db/x",
    "src/main/kotlin/a/App.kt": src("package a", "import org.springframework.boot.autoconfigure.SpringBootApplication", "import org.springframework.boot.runApplication", "@SpringBootApplication", "class App", "fun main(args: Array<String>) { runApplication<App>(*args) }"),
    "src/main/kotlin/a/Items.kt": src("package a", "import org.springframework.web.bind.annotation.*", "import org.springframework.data.mongodb.repository.MongoRepository", "interface ItemRepository : MongoRepository<Item, String>", "data class Item(val id: String)",
      '@RestController @RequestMapping("/items")', "class Items(private val repo: ItemRepository) {", '  @GetMapping("/{id}") fun one(@PathVariable id: String) = repo.findById(id)', "  @PostMapping fun add(@RequestBody item: Item): Item = repo.save(item)", '  // @GetMapping("/no")', "}"),
  });
  assert.deepEqual(apps(spring), ["api-root api high"]);
  assert.deepEqual(routes(spring, "api-root"), ["POST /items Items.add", "GET /items/:id Items.one"]);
  assert.equal(rel(spring, "api-root", "store-mongodb").confidence, "high");
  const ktor = analyse({
    "build.gradle.kts": src("dependencies {", '  implementation("io.ktor:ktor-server-netty:2.3")', "}"),
    "src/main/kotlin/k/Main.kt": src("package k", "import io.ktor.server.engine.*", "import io.ktor.server.netty.*", "import io.ktor.server.routing.*", "import io.ktor.server.application.*",
      'const val API = "/api"', "fun main() { embeddedServer(Netty, port = 8081) { routing { route(API) { users() } ; get(\"/health\") { } } }.start(wait = true) }",
      'fun Route.users() { route("/users") { get { } ; authenticate { delete("/{id}") { } } } }'),
  });
  assert.deepEqual(routes(ktor, "api-root").sort(), ["DELETE /api/users/:id (inline handler)", "GET /api/users (inline handler)", "GET /health (inline handler)"]);
});

test("services that call each other by application name: Feign, RestTemplate, and a gateway's routes", () => {
  const web = "import org.springframework.web.bind.annotation.*;";
  const run = analyse({
    "users/pom.xml": boot("users"), "users/src/main/java/u/App.java": start("u"),
    "users/src/main/resources/application.yml": src("spring:", "  application:", "    name: users-service"),
    "users/src/main/java/u/Users.java": src("package u;", web, '@RestController @RequestMapping("/users") class Users {', '  @GetMapping("/{id}") public String one(@PathVariable String id) { return id; }', "  @PostMapping public void add() {} }"),
    "orders/pom.xml": boot("orders", dep("org.springframework.cloud", "spring-cloud-starter-openfeign")), "orders/src/main/java/o/App.java": start("o"),
    "orders/src/main/resources/application.yml": src("spring:", "  application:", "    name: orders-service"),
    "orders/src/main/java/o/UsersClient.java": src("package o;", web, "import org.springframework.cloud.openfeign.FeignClient;", '@FeignClient(name = "users-service")', "interface UsersClient {", '  @GetMapping("/users/{id}") String one(@PathVariable("id") String id);', "}"),
    "orders/src/main/java/o/Orders.java": src("package o;", web, "import org.springframework.web.client.RestTemplate;", '@RestController @RequestMapping("/orders") class Orders {', "  RestTemplate http; UsersClient users;",
      '  @GetMapping public String all() { http.postForObject("http://users-service/users", null, String.class); return users.one("1"); }', '  @GetMapping("/x") public void x() { http.getForObject("https://api.example.com/v1", String.class); } }'),
    "gateway/pom.xml": pom("gateway", dep("org.springframework.cloud", "spring-cloud-starter-gateway")), "gateway/src/main/java/g/App.java": start("g"),
    "gateway/src/main/resources/application.yml": src("spring:", "  cloud:", "    gateway:", "      routes:", "        - id: users", "          uri: lb://users-service", "          predicates:", "            - Path=/api/users/**", "        - id: orders", "          uri: lb://orders-service", "          predicates:", "            - Path=/api/orders/**"),
  });
  const line = rel(run, "api-orders", "api-users");
  assert.ok(line, "orders calls users");
  assert.equal(line.metrics.find((m) => m.key === "endpoints").value, 2, "one through Feign, one through RestTemplate");
  assert.equal(line.targetCheck.status, "agrees");
  assert.equal(rel(run, "api-users", "api-orders"), undefined);
  for (const to of ["api-users", "api-orders"]) {
    const forward = rel(run, "api-gateway", to);
    assert.deepEqual([forward.detection, forward.confidenceReasons], ["gateway-route", [{ code: "gateway-route", value: 1 }]]);
  }
});

// ── Build files, and texts made to be slow ──────────────────────────────────────────────────────────────────────────

test("a pom's own name, scopes and main class; a Gradle script's dependencies by configuration", () => {
  const m = readPom("a/pom.xml", pom("svc", dep("g", "a") + dep("g", "t", "test"), "<properties><start-class>x.Main</start-class></properties>"));
  assert.deepEqual([m.name, m.dependencies, m.testDependencies, m.mainClasses.map((c) => c.name)], ["svc", ["g:a"], ["g:t"], ["x.Main"]]);
  assert.equal(readPom("pom.xml", "not xml <"), null);
  const g = readGradle("build.gradle.kts", src("plugins { application; id(\"war\") }", "dependencies {", '  implementation("a:b:1.0")', '  testImplementation("c:d:2")', "  implementation(libs.spring.boot.starter.web)", '  // implementation("no:no:1")', "}", 'application { mainClass.set("x.Main") }'));
  assert.deepEqual([g.dependencies, g.testDependencies, g.packaging, g.mainClasses[0].name], [["a:b", "libs:spring-boot-starter-web"], ["c:d"], "war", "x.Main"]);
  const old = readGradle("build.gradle", 'dependencies {\n compile "a:b:1",\n   "c:d:2"\n testCompile "e:f:3"\n}');
  assert.deepEqual([old.dependencies, old.testDependencies], [["a:b", "c:d"], ["e:f"]]);
  assert.deepEqual(xmlNodes("<a><b/><c>t</c></a>").map((n) => [n.path, n.text]), [["a", ""], ["a/b", ""], ["a/c", "t"]]);
});

test("long comments, long names and unclosed texts are read in time", () => {
  const started = Date.now();
  analyse({
    "pom.xml": pom("slow"), "settings.gradle": `include ${"'a' ".repeat(3000)}!`, "build.xml": `<project ${"a ".repeat(20000)}`,
    "src/main/java/A.java": `/*${"\n * text".repeat(20000)}\n*/\npackage p;\nclass A { String s = ${"abcdefgh.".repeat(3000)}call(); }`,
    "src/main/java/B.java": `import javax.servlet.*;\n@WebServlet(${'"/x",'.repeat(4000)}\nclass B {${"@Get(".repeat(3000)}`,
    "src/main/java/C.java": `class C { ${"/* \n */".repeat(20000)} String t = "${"\\\\".repeat(20000)}`,
  });
  assert.ok(Date.now() - started < 5000, `${Date.now() - started} ms`);
});
