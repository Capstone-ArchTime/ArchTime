// E4 / CF-02 / CF-03: what kind of architecture a snapshot has, as a checklist with evidence (design 06 §5), and the
// Folder view (FACT). Product hints over the mined dependencies; the frozen research method is not touched.
import test from "node:test";
import assert from "node:assert/strict";
import { coverageShare, folderDepthFor, folderMapping, identifyArchitecture, layerOf, scopesOf } from "../src/domain/architecture/identify.ts";
import { buildView } from "../src/domain/architecture/buildView.ts";
import { validateView } from "../src/domain/architecture/validate.ts";

const edgesOf = (pairs) => pairs.map(([source, target]) => ({ source, target }));
const style = (scope, name) => scope.styles.find((s) => s.style === name);
const criterion = (result, id) => result.criteria.find((c) => c.id === id);

/** A small clean back end: presentation → application → domain ← infrastructure, interfaces in the application layer. */
function cleanBackend(prefix = "src") {
  const f = (p) => `${prefix}/${p}`;
  const files = [
    "presentation/controllers/OrderController.ts", "presentation/routes/order.routes.ts",
    "application/use-cases/PlaceOrder.ts", "application/use-cases/CancelOrder.ts", "application/interfaces/IOrderRepository.ts",
    "domain/entities/Order.ts", "domain/entities/Customer.ts",
    "infrastructure/repositories/MongoOrderRepository.ts", "infrastructure/database/OrderModel.ts",
  ].map(f);
  const edges = edgesOf([
    ["presentation/routes/order.routes.ts", "presentation/controllers/OrderController.ts"],
    ["presentation/controllers/OrderController.ts", "application/use-cases/PlaceOrder.ts"],
    ["presentation/controllers/OrderController.ts", "application/use-cases/CancelOrder.ts"],
    ["application/use-cases/PlaceOrder.ts", "domain/entities/Order.ts"],
    ["application/use-cases/PlaceOrder.ts", "application/interfaces/IOrderRepository.ts"],
    ["application/use-cases/CancelOrder.ts", "domain/entities/Order.ts"],
    ["domain/entities/Order.ts", "domain/entities/Customer.ts"],
    ["infrastructure/repositories/MongoOrderRepository.ts", "application/interfaces/IOrderRepository.ts"],
    ["infrastructure/repositories/MongoOrderRepository.ts", "domain/entities/Order.ts"],
    ["infrastructure/repositories/MongoOrderRepository.ts", "infrastructure/database/OrderModel.ts"],
  ].map(([a, b]) => [f(a), f(b)]));
  return { files, edges };
}

test("layerOf: the first folder below the scope that names a layer decides", () => {
  assert.equal(layerOf("BE/src/infrastructure/database/models/User.ts", "BE"), "infrastructure");
  assert.equal(layerOf("BE/src/application/use-cases/Login.ts", "BE"), "application");
  assert.equal(layerOf("FE/src/pages/Home.tsx", "FE"), "ui-page");
  assert.equal(layerOf("FE/src/components/Button.tsx", "FE"), "ui-component");
  assert.equal(layerOf("src/index.ts"), "other");
});

test("A clean back end is Clean (Strong); each criterion carries its evidence", () => {
  const result = identifyArchitecture(cleanBackend());
  assert.equal(result.scopes.length, 1);
  const [scope] = result.scopes;
  assert.equal(scope.coverage.ratio, 1);
  assert.equal(scope.primary, "clean");
  const clean = style(scope, "clean");
  assert.equal(clean.level, "strong");
  assert.equal(criterion(clean, "domain-independent").evidence.count, 0);
  assert.equal(criterion(clean, "interfaces-present").evidence.count, 1);
  // Classic layering counts infrastructure → application (implementing an application interface) as upward; Clean allows it.
  const layered = style(scope, "layered");
  assert.deepEqual([criterion(layered, "layer-direction").evidence.count, criterion(layered, "layer-direction").evidence.total], [5, 6]);
  assert.equal(layered.level, "weak");
  assert.equal(style(scope, "mvc").level, "none");
  assert.deepEqual(scope.layerEdges.find((e) => e.from === "presentation" && e.to === "application"), { from: "presentation", to: "application", count: 2 });
});

test("A layered back end whose services call the repositories is Layered, not Clean, though the folder names are the same", () => {
  // The same folders as the clean back end; the services import the repositories instead of an interface.
  const f = (p) => `src/${p}`;
  const files = [
    "presentation/controllers/OrderController.ts", "presentation/routes/order.routes.ts",
    "application/services/OrderService.ts", "application/services/CustomerService.ts",
    "domain/entities/Order.ts", "domain/entities/Customer.ts",
    "infrastructure/repositories/OrderRepository.ts", "infrastructure/repositories/CustomerRepository.ts",
  ].map(f);
  const edges = edgesOf([
    ["presentation/routes/order.routes.ts", "presentation/controllers/OrderController.ts"],
    ["presentation/controllers/OrderController.ts", "application/services/OrderService.ts"],
    ["presentation/controllers/OrderController.ts", "application/services/CustomerService.ts"],
    ["application/services/OrderService.ts", "infrastructure/repositories/OrderRepository.ts"],
    ["application/services/CustomerService.ts", "infrastructure/repositories/CustomerRepository.ts"],
    ["application/services/OrderService.ts", "domain/entities/Order.ts"],
    ["infrastructure/repositories/OrderRepository.ts", "domain/entities/Order.ts"],
    ["infrastructure/repositories/CustomerRepository.ts", "domain/entities/Customer.ts"],
  ].map(([a, b]) => [f(a), f(b)]));
  const [scope] = identifyArchitecture({ files, edges }).scopes;
  assert.equal(scope.primary, "layered");
  const clean = style(scope, "clean");
  assert.equal(clean.level, "weak");
  const inversion = criterion(clean, "dependency-inversion");
  assert.equal(inversion.required, true);
  assert.equal(inversion.met, false);
  assert.deepEqual([inversion.evidence.count, inversion.evidence.total], [2, 3]);
  // The clean back end, with the same folders, stays Clean and is not Layered.
  const [cleanScope] = identifyArchitecture(cleanBackend()).scopes;
  assert.equal(cleanScope.primary, "clean");
  assert.equal(criterion(style(cleanScope, "clean"), "dependency-inversion").met, true);
});

test("A domain that imports infrastructure is not Clean, and the offending import is shown", () => {
  const repo = cleanBackend();
  repo.edges.push({ source: "src/domain/entities/Order.ts", target: "src/infrastructure/database/OrderModel.ts" });
  const [scope] = identifyArchitecture(repo).scopes;
  const clean = style(scope, "clean");
  assert.notEqual(clean.level, "strong");
  assert.notEqual(clean.level, "moderate");
  assert.deepEqual(criterion(clean, "domain-independent").evidence.examples, ["src/domain/entities/Order.ts → src/infrastructure/database/OrderModel.ts"]);
});

test("Low coverage caps every style at Weak (the extractor may have missed dependencies)", () => {
  const repo = cleanBackend();
  const lonely = Array.from({ length: 30 }, (_, i) => `src/application/use-cases/Extra${i}.ts`);
  const [scope] = identifyArchitecture({ files: [...repo.files, ...lonely], edges: repo.edges }).scopes;
  assert.ok(scope.coverage.ratio < 0.4);
  assert.ok(scope.styles.every((s) => s.level === "weak" || s.level === "none"));
  assert.equal(scope.primary, null, "nothing is claimed as the architecture");
});

test("A front end with pages, components and state is component-based; a back end and a front end are two scopes", () => {
  const backend = cleanBackend("api/src");
  const fe = (p) => `web/src/${p}`;
  const frontFiles = ["pages/Home.tsx", "pages/Orders.tsx", "components/Button.tsx", "components/OrderList.tsx", "hooks/useOrders.ts", "features/orders/api.ts",
    "pages/Settings.tsx", "components/Card.tsx", "hooks/useAuth.ts", "App.tsx"].map(fe);
  const frontEdges = edgesOf([
    ["pages/Home.tsx", "components/Button.tsx"], ["pages/Orders.tsx", "components/OrderList.tsx"], ["components/OrderList.tsx", "hooks/useOrders.ts"],
    ["hooks/useOrders.ts", "features/orders/api.ts"], ["pages/Settings.tsx", "components/Card.tsx"], ["App.tsx", "pages/Home.tsx"], ["pages/Settings.tsx", "hooks/useAuth.ts"],
  ].map(([a, b]) => [fe(a), fe(b)]));
  assert.deepEqual(scopesOf([...backend.files, ...frontFiles, "api/src/server.ts", "web/src/main.tsx"]), ["api", "web"]);
  const result = identifyArchitecture({ files: [...backend.files, "api/src/server.ts", ...frontFiles], edges: [...backend.edges, ...frontEdges] });
  const api = result.scopes.find((s) => s.scope === "api");
  const web = result.scopes.find((s) => s.scope === "web");
  assert.equal(api.name, "API");
  assert.equal(api.primary, "clean");
  assert.equal(web.primary, "frontend-components");
  assert.equal(style(web, "frontend-components").level, "strong");
});

test("V-08: large folders named after layers stay one part, so a back end keeps its layers and the imports between them", () => {
  // Each layer folder holds 12 files: every one of them passes the 20 % / 10 files rule for a part on its own.
  const layers = ["domain", "application", "infrastructure", "presentation"];
  const files = layers.flatMap((l) => Array.from({ length: 12 }, (_, i) => `src/${l}/f${i}.ts`));
  const edges = edgesOf([
    ...Array.from({ length: 12 }, (_, i) => [`src/presentation/f${i}.ts`, `src/application/f${i}.ts`]),
    ...Array.from({ length: 12 }, (_, i) => [`src/application/f${i}.ts`, `src/domain/f${i}.ts`]),
    ...Array.from({ length: 12 }, (_, i) => [`src/infrastructure/f${i}.ts`, `src/domain/f${i}.ts`]),
  ]);
  assert.deepEqual(scopesOf(files), ["src"]);
  const [scope] = identifyArchitecture({ files, edges }).scopes;
  assert.deepEqual(scope.layers.map((l) => l.layer).sort(), [...layers].sort());
  assert.equal(scope.layers.find((l) => l.layer === "other"), undefined, "no file loses its layer");
  assert.ok(scope.layerEdges.some((e) => e.from === "application" && e.to === "domain"), "imports between layers are kept");
  assert.notEqual(scope.primary, null);
});

test("V-08: a back end and a front end are still two parts when only one of them is named like a layer", () => {
  const files = [...Array.from({ length: 12 }, (_, i) => `api/f${i}.ts`), ...Array.from({ length: 12 }, (_, i) => `web/f${i}.ts`)];
  assert.deepEqual(scopesOf(files), ["api", "web"], "`api` names a layer, `web` does not: two parts");
  const models = [...Array.from({ length: 12 }, (_, i) => `app/models/f${i}.ts`), ...Array.from({ length: 12 }, (_, i) => `app/views/f${i}.ts`)];
  assert.deepEqual(scopesOf(models), ["app"], "models and views are layers of one MVC application");
});

test("An MVC application and a repository with no recognisable structure", () => {
  const files = ["app/controllers/UsersController.ts", "app/controllers/PostsController.ts", "app/models/User.ts", "app/models/Post.ts", "app/views/users.ts", "app/views/posts.ts"];
  const edges = edgesOf([
    ["app/controllers/UsersController.ts", "app/models/User.ts"], ["app/controllers/PostsController.ts", "app/models/Post.ts"],
    ["app/controllers/UsersController.ts", "app/views/users.ts"], ["app/views/posts.ts", "app/models/Post.ts"],
  ]);
  const [mvc] = identifyArchitecture({ files, edges }).scopes;
  assert.equal(style(mvc, "mvc").level, "strong");
  assert.equal(mvc.primary, "mvc");

  const [plain] = identifyArchitecture({ files: ["a.ts", "b.ts", "c.ts"], edges: edgesOf([["a.ts", "b.ts"], ["b.ts", "c.ts"]]) }).scopes;
  assert.equal(plain.primary, null);
  assert.ok(plain.styles.every((s) => s.level === "none"));
});

test("Folder view: one box per folder, FACT, drawn from the same snapshot and valid whatever the folder count", () => {
  const { files, edges } = cleanBackend();
  const depth = folderDepthFor(files);
  assert.ok(depth >= 1);
  const mapping = folderMapping(files, 1);
  // A folder holding only one sub-folder counts as one level (src/domain/entities), as in the directory baseline.
  assert.deepEqual(mapping.map((c) => c.name).sort(), ["src/application", "src/domain/entities", "src/infrastructure", "src/presentation"]);
  assert.ok(mapping.every((c) => c.label === "FACT" && c.id.startsWith("folder:")));
  const graph = { nodes: files.map((id) => ({ id })), edges: edges.map((e) => ({ ...e, type: "imports" })) };
  const view = buildView({ projectId: "p", snapshotId: "s", title: "t", generator: "folder" }, graph, mapping);
  assert.equal(view.components.length, 4);
  assert.ok(view.edges.some((e) => e.source === "folder:src/presentation" && e.target === "folder:src/application"));
  assert.equal(validateView(view, { minComponents: 1, maxComponents: view.components.length }).ok, true);
});

test("An empty snapshot has no scopes and no claim", () => {
  const result = identifyArchitecture({ files: [], edges: [] });
  assert.deepEqual(result.scopes, []);
  assert.equal(result.coverage.ratio, 0);
});

test('V-09: the coverage threshold is compared with the exact share, not the rounded one', () => {
  // 5 000 files in four layer folders; pairs of files joined by one import each, every import going the right way.
  const layers = ['presentation', 'application', 'infrastructure', 'domain'];
  const files = layers.flatMap(l => Array.from({ length: 1250 }, (_, i) => `src/${l}/f${i}.ts`));
  const graph = connected => {
    const edges = [];
    for (let k = 0; k < connected / 2; k++) {
      const step = k % 3;
      edges.push({ source: `src/${layers[step]}/f${k}.ts`, target: `src/${layers[step + 1]}/f${k}.ts` });
    }
    return identifyArchitecture({ files, edges });
  };
  const below = graph(1998);
  assert.equal(below.scopes[0].coverage.ratio, 0.4, '1 998 of 5 000 files is shown as 40 %');
  assert.equal(coverageShare(below.scopes[0].coverage), 0.3996);
  assert.ok(below.scopes[0].styles.every(s => s.level === 'none' || s.level === 'weak'), 'but it is under the 40 % threshold, so nothing is above weak');
  assert.equal(below.scopes[0].primary, null);
  const at = graph(2000);
  assert.ok(at.scopes[0].styles.some(s => s.level === 'moderate' || s.level === 'strong'), 'exactly 40 % passes');
});

// ARCH-ID (16/12/2026): rules corrected after running the identification on public reference repositories. The paths
// below copy the shape of those repositories (none of their code); each test names the convention it stands for.

test("layerOf: lib/ and .NET project folders say where the code lives, not its layer, when a layer is named below them", () => {
  assert.equal(layerOf("lib/domain/User.js"), "domain", "lib/ is the source root of many JS projects");
  assert.equal(layerOf("lib/interfaces/controllers/UsersController.js"), "presentation");
  assert.equal(layerOf("lib/utils/strings.js"), "shared", "with no layer below, lib/ is shared code");
  assert.equal(layerOf("src/libs/ddd/aggregate-root.base.ts"), "shared");
  assert.equal(layerOf("src/Clean.Architecture.Core/ContributorAggregate/Contributor.cs"), "domain", "Core is the domain of a .NET Clean template");
  assert.equal(layerOf("src/Clean.Architecture.Core/Services/DeleteService.cs"), "domain", "a synonym below a project stays in the project");
  assert.equal(layerOf("src/Clean.Architecture.UseCases/Create/CreateCommand.cs"), "application");
  assert.equal(layerOf("src/Clean.Architecture.Infrastructure/Data/AppDbContext.cs"), "infrastructure");
  assert.equal(layerOf("src/Clean.Architecture.Web/Contributors/Create.cs"), "presentation");
  assert.equal(layerOf("src/Minimal.Web/Domain/Cart.cs"), "domain", "a layer named outright inside one project wins");
  assert.equal(layerOf("docs/v1.2/notes.ts"), "other", "a dotted folder that is not a project names nothing");
});

/** A hexagonal back end whose ports are named by the file (`*.port.ts`) and whose adapters implement them from `database/`. */
function hexagonalByFileName() {
  const m = (p) => `src/modules/user/${p}`;
  const files = [
    m("domain/user.entity.ts"), m("domain/user.errors.ts"), m("domain/value-objects/address.ts"),
    m("application/create-user.service.ts"), m("application/delete-user.service.ts"),
    m("database/user.repository.port.ts"), m("database/user.repository.ts"), m("database/user.mapper.ts"),
    m("api/create-user.controller.ts"), m("api/delete-user.controller.ts"),
  ];
  const edges = edgesOf([
    [m("domain/user.entity.ts"), m("domain/value-objects/address.ts")], [m("domain/user.entity.ts"), m("domain/user.errors.ts")],
    [m("application/create-user.service.ts"), m("database/user.repository.port.ts")], [m("application/create-user.service.ts"), m("domain/user.entity.ts")],
    [m("application/delete-user.service.ts"), m("database/user.repository.port.ts")], [m("application/delete-user.service.ts"), m("domain/user.entity.ts")],
    [m("database/user.repository.port.ts"), m("domain/user.entity.ts")],
    [m("database/user.repository.ts"), m("database/user.repository.port.ts")], [m("database/user.repository.ts"), m("database/user.mapper.ts")],
    [m("database/user.mapper.ts"), m("domain/user.entity.ts")],
    [m("api/create-user.controller.ts"), m("application/create-user.service.ts")], [m("api/delete-user.controller.ts"), m("application/delete-user.service.ts")],
  ]);
  return { files, edges };
}

test("Ports named by the file and the infrastructure that implements them are ports and adapters: Hexagonal comes first on a tie", () => {
  const [scope] = identifyArchitecture(hexagonalByFileName()).scopes;
  const hex = style(scope, "hexagonal");
  assert.ok(criterion(hex, "ports-and-adapters").met);
  assert.ok(criterion(hex, "adapters-use-ports").evidence.examples.includes("src/modules/user/database/user.repository.ts → src/modules/user/database/user.repository.port.ts"));
  assert.equal(hex.level, style(scope, "clean").level, "Clean is met as well");
  assert.equal(scope.primary, "hexagonal", "the more specific claim is shown first");
  // A service importing the repository itself breaks the rule.
  const broken = hexagonalByFileName();
  broken.edges.push({ source: "src/modules/user/application/create-user.service.ts", target: "src/modules/user/database/user.repository.ts" });
  const [bad] = identifyArchitecture(broken).scopes;
  assert.equal(criterion(style(bad, "hexagonal"), "core-not-adapters").met, false);
});

test("Shared code named like an adapter (an annotation in common/) is not an adapter", () => {
  const p = (x) => `src/main/java/io/example/app/${x}`;
  const files = [p("application/port/in/SendMoneyUseCase.java"), p("application/port/out/LoadAccountPort.java"), p("application/service/SendMoneyService.java"),
    p("adapter/in/web/SendMoneyController.java"), p("adapter/out/persistence/AccountPersistenceAdapter.java"), p("common/PersistenceAdapter.java")];
  const edges = edgesOf([
    [p("application/service/SendMoneyService.java"), p("application/port/in/SendMoneyUseCase.java")], [p("application/service/SendMoneyService.java"), p("application/port/out/LoadAccountPort.java")],
    [p("application/service/SendMoneyService.java"), p("common/PersistenceAdapter.java")],
    [p("adapter/in/web/SendMoneyController.java"), p("application/port/in/SendMoneyUseCase.java")],
    [p("adapter/out/persistence/AccountPersistenceAdapter.java"), p("application/port/out/LoadAccountPort.java")], [p("adapter/out/persistence/AccountPersistenceAdapter.java"), p("common/PersistenceAdapter.java")],
  ]);
  const [scope] = identifyArchitecture({ files, edges }).scopes;
  assert.equal(criterion(style(scope, "hexagonal"), "core-not-adapters").met, true);
  assert.equal(scope.primary, "hexagonal");
});

test("In a front end, the router folder holds pages; in a back end, routes stay its HTTP layer", () => {
  const fe = (p) => `src/${p}`;
  const files = ["app/routes/dashboard.tsx", "app/routes/users.tsx", "app/routes/settings.tsx", "components/ui/button.tsx", "components/ui/table.tsx",
    "components/layouts/content-layout.tsx", "features/users/api/get-users.ts", "features/users/components/users-list.tsx", "hooks/use-disclosure.ts", "app/router.tsx"].map(fe);
  const edges = edgesOf([
    ["app/router.tsx", "app/routes/dashboard.tsx"], ["app/routes/dashboard.tsx", "components/layouts/content-layout.tsx"], ["app/routes/users.tsx", "features/users/components/users-list.tsx"],
    ["app/routes/users.tsx", "components/layouts/content-layout.tsx"], ["features/users/components/users-list.tsx", "components/ui/table.tsx"],
    ["features/users/components/users-list.tsx", "features/users/api/get-users.ts"], ["app/routes/settings.tsx", "hooks/use-disclosure.ts"], ["components/ui/table.tsx", "components/ui/button.tsx"],
  ].map(([a, b]) => [fe(a), fe(b)]));
  const [scope] = identifyArchitecture({ files, edges }).scopes;
  assert.equal(scope.layers.find((l) => l.layer === "ui-page")?.files, 3, "the route files are pages");
  assert.equal(scope.layers.find((l) => l.layer === "presentation"), undefined);
  assert.equal(scope.primary, "frontend-components");
  const [backend] = identifyArchitecture(cleanBackend()).scopes;
  assert.equal(backend.layers.find((l) => l.layer === "ui-page"), undefined, "order.routes.ts of a back end is not a page");
});

test("A routes → services → models back end is Layered: an ORM's models are its data tier", () => {
  const f = (p) => `src/${p}`;
  const files = ["api/routes/auth.ts", "api/routes/user.ts", "api/routes/order.ts", "services/auth.ts", "services/user.ts", "services/order.ts", "models/user.ts", "models/order.ts"].map(f);
  const edges = edgesOf([
    ["api/routes/auth.ts", "services/auth.ts"], ["api/routes/user.ts", "services/user.ts"], ["api/routes/order.ts", "services/order.ts"],
    ["services/auth.ts", "models/user.ts"], ["services/user.ts", "models/user.ts"], ["services/order.ts", "models/order.ts"], ["services/order.ts", "services/user.ts"],
  ].map(([a, b]) => [f(a), f(b)]));
  const [scope] = identifyArchitecture({ files, edges }).scopes;
  const layered = style(scope, "layered");
  assert.deepEqual(criterion(layered, "layers-present").evidence.examples, ["presentation", "application", "infrastructure"]);
  assert.equal(criterion(layered, "layer-direction").evidence.ratio, 1);
  assert.equal(scope.primary, "layered");
  assert.equal(scope.layers.find((l) => l.layer === "model")?.files, 2, "the layer list still says models");
});
