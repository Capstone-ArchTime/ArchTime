// Feature Flow of Java and Kotlin endpoints: the calls of a handler followed by the types written in the source text.
// Fixtures are small in-memory files; nothing is compiled, run or fetched.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { factsFromTexts } from "../src/infrastructure/c4/repositoryFacts.ts";
import { analyzeFacts } from "../src/infrastructure/c4/analyze.ts";
import { traceJavaRoute } from "../src/infrastructure/c4/javaFlow.ts";
import { JvmTypes } from "../src/infrastructure/c4/javaTypes.ts";
import { FeatureFlowService } from "../src/infrastructure/c4/FeatureFlowService.ts";
import { flowCoverage } from "../src/domain/c4/flow.ts";

const src = (...lines) => lines.join("\n");
const SQL = [{ id: "store-mysql", name: "MySQL", kind: "datastore" }];
/** The flow of "METHOD /path", its routes read by the analysis itself from the same files. */
function flow(files, wanted, { neighbours = SQL, limits } = {}) {
  const manifest = '<project><artifactId>app</artifactId><dependencies><dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency></dependencies></project>';
  const all = { "pom.xml": manifest, ...files };
  const { facts, index } = factsFromTexts(Object.keys(all), new Map(Object.entries(all)));
  const run = analyzeFacts(facts, index, { system: { name: "F" }, snapshot: { fullHash: "a".repeat(40), hash: "aaaaaaa" }, generatedAt: "", componentsAvailable: false });
  const route = run.serverRoutes.flatMap(([, r]) => r).find((r) => `${r.method} ${r.path}` === wanted);
  assert.ok(route, `${wanted} is a route`);
  return traceJavaRoute(new JvmTypes(new Map(Object.entries(files))), { route, containerId: "api", neighbours, ...(limits ? { limits } : {}) });
}
const steps = (f) => {
  const name = new Map(f.nodes.map((n) => [n.id, n.name]));
  return f.edges.map((e) => `${name.get(e.source)} -> ${name.get(e.target)} ${e.kind} ${e.basis}${e.timing === "sync" ? "" : ` ${e.timing}`}${e.condition ? ` [${e.condition}]` : ""}`);
};
const has = (f, ...lines) => { const s = steps(f); for (const l of lines) assert.ok(s.includes(l), `${l}\n  not in\n  ${s.join("\n  ")}`); };

const P = "src/main/java/shop/";
const WEB = "import org.springframework.web.bind.annotation.*;";
const APP = { [`${P}App.java`]: src("package shop;", "import org.springframework.boot.SpringApplication;", "@org.springframework.boot.autoconfigure.SpringBootApplication", "public class App { public static void main(String[] a) { SpringApplication.run(App.class, a); } }") };
const SHOP = {
  ...APP,
  [`${P}OrderController.java`]: src(
    "package shop;", WEB, "import org.springframework.security.access.prepost.PreAuthorize;", "@RestController", '@RequestMapping("/orders")', "public class OrderController {",
    "  private final OrderService service;", "  OrderController(OrderService service) { this.service = service; }",
    '  @ModelAttribute("shop") public Shop shop() { return service.shop(); }',
    '  @GetMapping("/{id}") public OrderDto one(@PathVariable long id) { return service.one(id); }',
    "  @PreAuthorize(\"hasRole('USER')\")", "  @PostMapping public OrderDto add(@RequestBody Order order) {", "    if (order.isEmpty()) {", "      service.reject(order);", "    } else {", "      service.place(order);", "    }", "    return null;", "  }", "}"),
  [`${P}Shop.java`]: src("package shop;", "class Shop {}"),
  [`${P}OrderDto.java`]: src("package shop;", "class OrderDto { long id; long getId() { return id; } }"),
  [`${P}Order.java`]: src("package shop;", "class Order {", "  private List<Line> lines;", "  boolean isEmpty() { return Checks.none(lines); }", "  long getId() { return id; }", "}"),
  [`${P}Checks.java`]: src("package shop;", "class Checks { static boolean none(java.util.List<?> l) { return l == null || l.isEmpty(); } }"),
  [`${P}OrderService.java`]: src("package shop;", "public interface OrderService { Shop shop(); OrderDto one(long id); void place(Order o); void reject(Order o); }"),
  [`${P}OrderServiceImpl.java`]: src(
    "package shop;", "import org.springframework.stereotype.Service;", "import org.springframework.kafka.core.KafkaTemplate;", "import org.springframework.web.client.RestTemplate;", "import org.springframework.context.ApplicationEventPublisher;",
    "@Service", "class OrderServiceImpl implements OrderService {",
    "  private final OrderRepository orders;", "  private final KafkaTemplate<String, String> kafka;", "  private final RestTemplate http;", "  private final ApplicationEventPublisher events;", "  private Mailer mailer;",
    "  public Shop shop() { return null; }",
    "  public OrderDto one(long id) { return orders.findById(id).map(this::toDto).orElseThrow(); }",
    "  public void place(Order o) {", "    // orders.deleteAll(); is not code, nor is \"orders.deleteAll()\"", "    String s = \"orders.deleteAll()\";",
    "    orders.save(o);", "    orders.markPaid(o.getId());", '    kafka.send("orders.placed", "x");', '    http.postForObject("http://stock/reserve", o, Void.class);', "    events.publishEvent(new OrderPlaced(o));",
    "    try { mailer.send(o); } catch (RuntimeException e) { orders.count(); }", "  }",
    "  public void reject(Order o) { }",
    "  private OrderDto toDto(Order o) { return Mapping.dto(o); }", "}"),
  [`${P}Mapping.java`]: src("package shop;", "class Mapping { static OrderDto dto(Order o) { return build(o); } static OrderDto build(Order o) { return new OrderDto(); } }"),
  [`${P}OrderRepository.java`]: src("package shop;", "import org.springframework.data.jpa.repository.*;", "interface OrderRepository extends JpaRepository<Order, Long> {", '  @Modifying @Query("update Order o set o.paid = true where o.id = :id") int markPaid(long id);', "}"),
  [`${P}OrderPlaced.java`]: src("package shop;", "class OrderPlaced { OrderPlaced(Order o) {} }"),
  [`${P}Audit.java`]: src("package shop;", "import org.springframework.context.event.EventListener;", "class Audit { private AuditRepository audits;", "  @EventListener public void placed(OrderPlaced e) { audits.save(e); }", "  @EventListener public void other(Shop e) { audits.deleteAll(); } }"),
  [`${P}AuditRepository.java`]: src("package shop;", "import org.springframework.data.jpa.repository.JpaRepository;", "interface AuditRepository extends JpaRepository<Entry, Long> {}"),
  [`${P}Mailer.java`]: src("package shop;", "interface Mailer { void send(Order o); }"),
  [`${P}SmtpMailer.java`]: src("package shop;", "class SmtpMailer implements Mailer { public void send(Order o) { Checks.none(null); } }"),
  [`${P}SmsMailer.java`]: src("package shop;", "class SmsMailer implements Mailer { public void send(Order o) { Checks.none(null); } }"),
};

test("a Spring handler to its data: the one implementation of an interface, a repository's entity, the store", () => {
  const f = flow(SHOP, "GET /orders/:id");
  assert.equal(f.entryFound, true);
  assert.deepEqual(steps(f).sort(), [
    "GET /orders/:id -> OrderController.one ROUTE_HANDLER FACT",
    "GET /orders/:id -> OrderController.shop METHOD_CALL FACT",
    "OrderController.shop -> OrderServiceImpl.shop METHOD_CALL INFERENCE",
    "OrderController.one -> OrderServiceImpl.one METHOD_CALL INFERENCE",
    "OrderServiceImpl.one -> Order DATABASE_READ INFERENCE",
    "Order -> MySQL DATABASE_ACCESS INFERENCE",
    "OrderServiceImpl.one -> OrderServiceImpl.toDto METHOD_CALL FACT callback",
    "OrderServiceImpl.toDto -> Mapping.dto METHOD_CALL FACT",
    "Mapping.dto -> Mapping.build METHOD_CALL FACT",
  ].sort());
  const c = flowCoverage(f.nodes, f.edges, f.truncated, f.limitations);
  assert.deepEqual([c.complete, c.data, c.service, c.notFollowed], [true, "reached", true, ["mounted-middleware"]]);
  const at = f.edges.find((e) => e.kind === "DATABASE_READ").at;
  assert.equal(at.file, `${P}OrderServiceImpl.java`);
  assert.match(at.code, /orders\.findById\(id\)/);
});

test("writes, a message, a request, an event with its listeners, a guard; branches and candidates are shown, none chosen", () => {
  const f = flow(SHOP, "POST /orders");
  has(f,
    `POST /orders -> @PreAuthorize("hasRole('USER')") MIDDLEWARE FACT`,
    "OrderController.add -> Order.isEmpty METHOD_CALL FACT",
    "OrderController.add -> OrderServiceImpl.reject METHOD_CALL INFERENCE [if (order.isEmpty())]",
    "OrderController.add -> OrderServiceImpl.place METHOD_CALL INFERENCE [if (order.isEmpty()) else]",
    "OrderServiceImpl.place -> KafkaTemplate: orders.placed QUEUE_PUBLISH INFERENCE fire-and-forget",
    "OrderServiceImpl.place -> HTTP request (RestTemplate) EXTERNAL_API INFERENCE",
    'OrderServiceImpl.place -> event "OrderPlaced" EVENT_EMIT FACT',
    'event "OrderPlaced" -> Audit.placed EVENT_HANDLER INFERENCE callback',
    "Audit.placed -> Entry DATABASE_WRITE INFERENCE",
    "OrderServiceImpl.place -> Mailer.send METHOD_CALL AMBIGUOUS",
    "OrderServiceImpl.place -> Order DATABASE_READ INFERENCE [catch]");
  const write = f.edges.find((e) => e.kind === "DATABASE_WRITE" && e.source.includes("place"));
  assert.equal(write.count, 2, "save(), and the update its @Query writes; nothing from the comment or the string");
  assert.ok(!f.nodes.some((n) => n.name === "Audit.other"), "a listener of another type");
  assert.deepEqual(f.nodes.find((n) => n.basis === "AMBIGUOUS").candidates.map((c) => c.name).sort(), ["SmsMailer.send", "SmtpMailer.send"]);
  assert.equal(flowCoverage(f.nodes, f.edges, f.truncated, f.limitations).complete, false);
  // The injection names one of them, or one is marked as the one to use.
  const primary = { ...SHOP, [`${P}SmsMailer.java`]: SHOP[`${P}SmsMailer.java`].replace("class", "@org.springframework.context.annotation.Primary class") };
  has(flow(primary, "POST /orders"), "OrderServiceImpl.place -> SmsMailer.send METHOD_CALL INFERENCE");
  const named = { ...SHOP, [`${P}OrderServiceImpl.java`]: SHOP[`${P}OrderServiceImpl.java`].replace("private Mailer", '@Qualifier("smtpMailer") private Mailer') };
  has(flow(named, "POST /orders"), "OrderServiceImpl.place -> SmtpMailer.send METHOD_CALL INFERENCE");
});

test("a handler a controller inherits runs on the controller itself; what cannot be typed is left open", () => {
  const f = flow({
    ...APP,
    [`${P}Base.java`]: src("package shop;", WEB, "abstract class Base<T> {", "  abstract String kind();", '  String show() { return kind() + Text.join("a"); }', "}"),
    [`${P}Text.java`]: src("package shop;", "class Text { static String join(String s) { return s.trim() + s.length(); } }"),
    [`${P}A.java`]: src("package shop;", WEB, "@RestController class A extends Base<String> {", "  Jobs jobs = Factory.of();", '  @GetMapping("/a") public String a() { var x = Lib.make(); x.reindex(); return show(); }', "  String kind() { return Text.join(\"k\"); }", "}"),
    [`${P}B.java`]: src("package shop;", WEB, "@RestController class B extends Base<String> { String kind() { return Text.join(\"b\"); } }"),
    [`${P}Index.java`]: src("package shop;", "class Index { void reindex() { Text.join(\"i\"); } }"),
  }, "GET /a");
  has(f, "A.a -> Base.show METHOD_CALL FACT", "Base.show -> A.kind METHOD_CALL FACT", "A.a -> x.reindex() UNKNOWN UNKNOWN");
  assert.deepEqual(f.nodes.find((n) => n.name === "x.reindex()").candidates.map((c) => c.name), ["Index.reindex"]);
});

test("JDBC and an entity manager: the statement decides read or write; a command goes to the method that takes it", () => {
  const f = flow({
    ...APP,
    [`${P}C.java`]: src("package shop;", WEB, "import org.springframework.jdbc.core.JdbcTemplate;", "import jakarta.persistence.EntityManager;", "import org.axonframework.commandhandling.gateway.CommandGateway;", "@RestController class C {",
      "  JdbcTemplate jdbc; EntityManager em; CommandGateway gateway;",
      '  @GetMapping("/c") public void c() { jdbc.query("select 1", r -> 1); jdbc.update("delete from t"); em.find(Item.class, 1L); em.persist(new Item()); gateway.send(new Ship(1)); } }'),
    [`${P}Item.java`]: src("package shop;", "class Item {}"),
    [`${P}Ship.java`]: src("package shop;", "class Ship { Ship(int i) {} }"),
    [`${P}Ships.java`]: src("package shop;", "class Ships { @CommandHandler void on(Ship s) { Tools.go(1); } }"),
    [`${P}Tools.java`]: src("package shop;", "class Tools { static void go(int i) { System.out.println(i); } }"),
  }, "GET /c");
  has(f, "C.c -> MySQL DATABASE_READ INFERENCE", "C.c -> MySQL DATABASE_WRITE INFERENCE", "C.c -> Item DATABASE_READ INFERENCE", "C.c -> Item DATABASE_WRITE INFERENCE", 'C.c -> command "Ship" EVENT_EMIT FACT', 'command "Ship" -> Ships.on EVENT_HANDLER INFERENCE callback', "Ships.on -> Tools.go METHOD_CALL FACT");
});

test("Kotlin: a Ktor route written in place, a service of the constructor, an Exposed table", () => {
  const K = "src/main/kotlin/app/";
  const f = flow({
    [`${K}Main.kt`]: src("package app", "import io.ktor.server.application.*", "import io.ktor.server.routing.*", "import io.ktor.server.netty.*", "import io.ktor.server.engine.*",
      "fun main() { embeddedServer(Netty, port = 8080) { routing { users(UserService(UserRepository())) } }.start(true) }",
      "fun Route.users(service: UserService) {", '  route("/users") {', '    get("/{id}") {', '      val id = call.parameters["id"] ?: return@get', "      call.respond(service.find(id))", "    }", "    post {", "      val dto = call.receive<UserDto>()", "      dto.check()", "      service.add(dto)", "    }", "  }", "}"),
    [`${K}UserDto.kt`]: src("package app", "data class UserDto(val name: String) {", "  fun check() { require(name.isNotBlank()) { fail(name) } }", "}", 'fun fail(n: String) = "bad ${n.trim()}"'),
    [`${K}UserService.kt`]: src("package app", "class UserService(private val repo: UserRepository) {", "  fun find(id: String) = repo.byId(id)", "  fun add(dto: UserDto) = repo.insert(dto)", "}"),
    [`${K}UserRepository.kt`]: src("package app", "import org.jetbrains.exposed.sql.*", "import org.jetbrains.exposed.sql.transactions.transaction", 'object Users : Table("users") { val name = varchar("name", 50) }',
      "class UserRepository {", "  fun byId(id: String) = transaction { Users.select { Users.name eq id }.firstOrNull() }", "  fun insert(dto: UserDto) = transaction { Users.insert { it[name] = dto.name } }", "}"),
    "pom.xml": "<project><artifactId>app</artifactId><dependencies><dependency><groupId>io.ktor</groupId><artifactId>ktor-server-netty</artifactId></dependency></dependencies></project>",
  }, "POST /users");
  has(f, "POST /users -> (inline handler) ROUTE_HANDLER FACT", "(inline handler) -> UserService.add METHOD_CALL FACT", "(inline handler) -> UserDto.check METHOD_CALL FACT", "UserService.add -> UserRepository.insert METHOD_CALL FACT", "UserRepository.insert -> Users DATABASE_WRITE INFERENCE", "Users -> MySQL DATABASE_ACCESS INFERENCE");
  assert.ok(!f.nodes.some((n) => n.name === "UserService.find"), "only this route's block");
});

test("a flow stops at its limits and says so; recursion ends; a missing file is reported", () => {
  const chain = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`${P}S${i}.java`, src("package shop;", `class S${i} { static void go(int n) { S${i + 1 === 30 ? 0 : i + 1}.go(n + 1); System.out.println(n); } }`)]));
  const files = { ...APP, ...chain, [`${P}R.java`]: src("package shop;", WEB, '@RestController class R { @GetMapping("/r") public void r() { S0.go(1); } }') };
  const short = flow(files, "GET /r");
  assert.equal(short.truncated, true);
  assert.ok(short.limitations.some((l) => l.startsWith("truncated (depth 12")));
  const whole = flow(files, "GET /r", { limits: { depth: 100 } });
  assert.deepEqual([whole.truncated, whole.nodes.length], [false, 32], "the ring of calls is walked once");
  const gone = traceJavaRoute(new JvmTypes(new Map()), { route: { method: "GET", path: "/r", file: "R.java", line: 1, handler: "R.r" }, containerId: "api" });
  assert.deepEqual([gone.entryFound, gone.nodes.length], [false, 1]);
});

test("texts made to be slow are traced in time", () => {
  const started = Date.now();
  const deep = "f(".repeat(3000) + ")".repeat(3000);
  const f = flow({ ...APP, [`${P}Z.java`]: src("package shop;", WEB, '@RestController class Z { @GetMapping("/z") public void z() {', `  int a = ${deep};`, `  x${".y()".repeat(4000)};`, `  if (${"a && ".repeat(4000)}b) { g(); }`, "}", "  void g() { h(); h(); }", "  void h() { System.out.println(1); } }") }, "GET /z");
  assert.equal(f.entryFound, true);
  assert.ok(Date.now() - started < 8000, `${Date.now() - started} ms`);
});

test("the service reads a Java container from git at the commit and traces it in the worker", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "java-flow-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" } }).trim();
  for (const [f, text] of Object.entries(SHOP)) { fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); }
  git("init", "-q"); git("add", "-A"); git("commit", "-q", "-m", "one");
  const route = { method: "GET", path: "/orders/:id", file: `${P}OrderController.java`, line: 10, handler: "OrderController.one" };
  const service = { id: "c-service", name: "Order service" };
  const source = { snapshotId: "s", fullHash: git("rev-parse", "HEAD"), dir, files: Object.keys(SHOP), routes: [route], componentOf: new Map([[`${P}OrderServiceImpl.java`, service]]), neighbours: SQL };
  const flows = new FeatureFlowService({ flowSource: async () => source }, { idleMs: 50 });
  const { data: listed } = await flows.entrypoints("p", "api", "s");
  const { status, data } = await flows.flow("p", "api", listed.entries[0].id, "s");
  assert.equal(status, "ready");
  assert.equal(data.flowVersion, "flow-v0.5");
  assert.equal(data.stats.files, Object.keys(SHOP).length);
  assert.ok(data.edges.some((e) => e.kind === "DATABASE_READ"));
  assert.equal(data.nodes.find((n) => n.name === "OrderServiceImpl.one").componentName, "Order service");
  assert.equal((await flows.flow("p", "api", listed.entries[0].id, "s")).data.stats.programCached, true);
});
