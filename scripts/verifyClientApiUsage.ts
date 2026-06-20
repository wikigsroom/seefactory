import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

type ClientCall = {
  client: "app" | "admin";
  method: HttpMethod;
  path: string;
  source: string;
  line: number;
};

type UnresolvedCall = {
  client: "app" | "admin";
  callee: string;
  source: string;
  line: number;
  firstArgument: string;
};

type OpenApiRoute = {
  method: HttpMethod;
  path: string;
};

type AllowedUnresolvedCall = Pick<UnresolvedCall, "client" | "callee" | "source" | "firstArgument"> & {
  reason: string;
  requiredRoutes: Array<Pick<ClientCall, "method" | "path">>;
};

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const workspaceRoot = resolve(backendRoot, "..");

const clientSources = [
  {
    client: "app" as const,
    root: resolve(workspaceRoot, "app/src/services"),
    callees: ["request", "send"],
    prefix: ""
  },
  {
    client: "admin" as const,
    root: resolve(workspaceRoot, "admin/src"),
    callees: ["apiRequest", "send"],
    prefix: "/admin"
  }
];

const allowedUnresolvedCalls: AllowedUnresolvedCall[] = [
  {
    client: "admin",
    callee: "apiRequest",
    source: "admin/src/pages/ResourcePage.tsx",
    firstArgument: "path",
    reason: "ResourcePage runAction(path) is covered by explicit runAction(...) wrapper extraction.",
    requiredRoutes: []
  },
  {
    client: "admin",
    callee: "apiRequest",
    source: "admin/src/pages/ResourcePage.tsx",
    firstArgument: "editingRow ? `/${resource}/${id}` : `/${resource}`",
    reason: "ResourcePage generic create/edit maps to documented /admin/{resource} routes.",
    requiredRoutes: [
      { method: "POST", path: "/admin/{resource}" },
      { method: "PATCH", path: "/admin/{resource}/{id}" }
    ]
  },
  {
    client: "admin",
    callee: "apiRequest",
    source: "admin/src/pages/SettingsPage.tsx",
    firstArgument: "editing ? `/admin-users/${form.id}` : \"/admin-users\"",
    reason: "SettingsPage admin create/edit maps to documented admin user routes.",
    requiredRoutes: [
      { method: "POST", path: "/admin/admin-users" },
      { method: "PATCH", path: "/admin/admin-users/{id}" }
    ]
  }
];

function readSourceFiles(root: string) {
  const files: string[] = [];
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const fullPath = join(dir, entry);
      const stat = statSync(fullPath);
      if (stat.isDirectory()) {
        visit(fullPath);
      } else if ([".js", ".jsx", ".ts", ".tsx"].includes(extname(entry))) {
        files.push(fullPath);
      }
    }
  };
  visit(root);
  return files.sort();
}

function extractOpenApiRoutes(): OpenApiRoute[] {
  const content = readFileSync(resolve(workspaceRoot, "docs/api/openapi.yaml"), "utf8");
  const routes: OpenApiRoute[] = [];
  let currentPath = "";
  for (const line of content.split(/\r?\n/)) {
    const pathMatch = line.match(/^  (\/[A-Za-z0-9_{}:/.\\-]+):\s*$/);
    if (pathMatch) {
      currentPath = pathMatch[1];
      continue;
    }
    const methodMatch = line.match(/^    (get|post|put|patch|delete):\s*$/);
    if (methodMatch && currentPath) {
      routes.push({
        method: methodMatch[1].toUpperCase() as HttpMethod,
        path: currentPath
      });
    }
  }
  return routes;
}

function lineOf(content: string, index: number) {
  return content.slice(0, index).split(/\r?\n/).length;
}

function isIdentifierBoundary(value: string | undefined) {
  return !value || !/[A-Za-z0-9_$]/.test(value);
}

function skipWhitespace(content: string, index: number) {
  let cursor = index;
  while (/\s/.test(content[cursor] || "")) cursor += 1;
  return cursor;
}

function findBalancedEnd(content: string, openIndex: number, openChar: string, closeChar: string) {
  let depth = 0;
  let quote = "";
  let escaped = false;
  for (let index = openIndex; index < content.length; index += 1) {
    const char = content[index];
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === quote) {
        quote = "";
      }
      continue;
    }
    if (char === "'" || char === "\"" || char === "`") {
      quote = char;
      continue;
    }
    if (char === openChar) {
      depth += 1;
    } else if (char === closeChar) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function splitTopLevelArguments(args: string) {
  const result: string[] = [];
  let start = 0;
  let depth = 0;
  let quote = "";
  let escaped = false;
  for (let index = 0; index < args.length; index += 1) {
    const char = args[index];
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === quote) {
        quote = "";
      }
      continue;
    }
    if (char === "'" || char === "\"" || char === "`") {
      quote = char;
      continue;
    }
    if (char === "(" || char === "{" || char === "[") depth += 1;
    if (char === ")" || char === "}" || char === "]") depth -= 1;
    if (char === "," && depth === 0) {
      result.push(args.slice(start, index).trim());
      start = index + 1;
    }
  }
  result.push(args.slice(start).trim());
  return result;
}

function skipTypeArguments(content: string, index: number) {
  const cursor = skipWhitespace(content, index);
  if (content[cursor] !== "<") return cursor;
  const end = findBalancedEnd(content, cursor, "<", ">");
  return end === -1 ? cursor : skipWhitespace(content, end + 1);
}

function extractCalls(content: string, callees: string[]) {
  const calls: Array<{ callee: string; args: string[]; index: number }> = [];
  const pattern = new RegExp(`\\b(${callees.join("|")})\\b`, "g");
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(content))) {
    const callee = match[1];
    const previousText = content.slice(Math.max(0, match.index - 24), match.index);
    if (content[match.index - 1] === "." || /\bfunction\s+$/.test(previousText)) {
      continue;
    }
    if (!isIdentifierBoundary(content[match.index - 1]) || !isIdentifierBoundary(content[match.index + callee.length])) {
      continue;
    }
    const cursor = skipTypeArguments(content, match.index + callee.length);
    if (content[cursor] !== "(") continue;
    const close = findBalancedEnd(content, cursor, "(", ")");
    if (close === -1) continue;
    calls.push({
      callee,
      args: splitTopLevelArguments(content.slice(cursor + 1, close)),
      index: match.index
    });
    pattern.lastIndex = close + 1;
  }
  return calls;
}

function templateLiteralValue(argument: string) {
  let output = "";
  let index = 1;
  while (index < argument.length) {
    const char = argument[index];
    if (char === "\\") {
      output += argument[index + 1] || "";
      index += 2;
      continue;
    }
    if (char === "`") return output;
    if (char === "$" && argument[index + 1] === "{") {
      const end = findBalancedEnd(argument, index + 1, "{", "}");
      if (end === -1) return null;
      const expression = argument.slice(index + 2, end);
      if (!expression.includes("?")) {
        output += "{param}";
      }
      index = end + 1;
      continue;
    }
    output += char;
    index += 1;
  }
  return null;
}

function literalValue(argument: string) {
  const trimmed = argument.trim();
  const quote = trimmed[0];
  if (!["'", "\"", "`"].includes(quote)) return null;
  if (quote === "`") return templateLiteralValue(trimmed);
  let escaped = false;
  for (let index = 1; index < trimmed.length; index += 1) {
    const char = trimmed[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === "\\") {
      escaped = true;
      continue;
    }
    if (char === quote) {
      return trimmed.slice(1, index);
    }
  }
  return null;
}

function normalizeClientPath(rawPath: string, prefix: string) {
  if (/^https?:\/\//.test(rawPath)) return null;
  let path = rawPath.replace(/\$\{[^}]+\}/g, "{param}");
  path = path.split(/[?#]/)[0] || "/";
  if (!path.startsWith("/")) return null;
  path = path.replace(/\/+/g, "/");
  if (path.length > 1) path = path.replace(/\/$/, "");
  return `${prefix}${path}`;
}

function detectMethod(optionsArgument = ""): HttpMethod {
  const methodMatch = optionsArgument.match(/\bmethod\s*:\s*["'`](GET|POST|PUT|PATCH|DELETE)["'`]/i);
  return methodMatch ? methodMatch[1].toUpperCase() as HttpMethod : "GET";
}

function extractStringObjectValues(content: string, objectName: string) {
  const objectMatch = content.match(new RegExp(`const\\s+${objectName}\\s*=\\s*\\{([\\s\\S]*?)\\}\\s*`, "m"));
  if (!objectMatch) return [];
  return Array.from(objectMatch[1].matchAll(/:\s*["'`]([^"'`]+)["'`]/g)).map((match) => match[1]);
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeSourcePath(path: string) {
  return path.replace(/\\/g, "/");
}

function segmentPattern(segment: string) {
  return new RegExp(`^${escapeRegExp(segment).replace(/\\\{[^}]+\\\}/g, "[^/]+")}$`);
}

function sampleSegment(segment: string) {
  return segment.replace(/\{[^}]+\}/g, "sample");
}

function segmentsCompatible(left: string, right: string) {
  if (left === right) return true;
  return segmentPattern(left).test(sampleSegment(right)) || segmentPattern(right).test(sampleSegment(left));
}

function pathsCompatible(clientPath: string, openApiPath: string) {
  const clientSegments = clientPath.split("/").filter(Boolean);
  const openApiSegments = openApiPath.split("/").filter(Boolean);
  if (clientSegments.length !== openApiSegments.length) return false;
  return clientSegments.every((segment, index) => segmentsCompatible(segment, openApiSegments[index]));
}

function routeDocumented(call: ClientCall, openApiRoutes: OpenApiRoute[]) {
  return openApiRoutes.some((route) => route.method === call.method && pathsCompatible(call.path, route.path));
}

function unresolvedAllowed(call: UnresolvedCall) {
  return allowedUnresolvedCalls.find((allowed) =>
    allowed.client === call.client &&
    allowed.callee === call.callee &&
    allowed.source === call.source &&
    allowed.firstArgument === call.firstArgument
  );
}

function extractClientCalls() {
  const calls: ClientCall[] = [];
  const unresolved: UnresolvedCall[] = [];
  for (const sourceGroup of clientSources) {
    for (const file of readSourceFiles(sourceGroup.root)) {
      const content = readFileSync(file, "utf8");
      const source = normalizeSourcePath(relative(workspaceRoot, file));
      if (sourceGroup.client === "admin" && source === "admin/src/pages/ResourcePage.tsx") {
        for (const call of extractCalls(content, ["runAction"])) {
          const rawPath = literalValue(call.args[0] || "");
          if (!rawPath) {
            unresolved.push({
              client: sourceGroup.client,
              callee: call.callee,
              source,
              line: lineOf(content, call.index),
              firstArgument: (call.args[0] || "").slice(0, 120)
            });
            continue;
          }
          const path = normalizeClientPath(rawPath, sourceGroup.prefix);
          if (path) {
            calls.push({
              client: sourceGroup.client,
              method: "POST",
              path,
              source,
              line: lineOf(content, call.index)
            });
          }
        }
      }
      for (const call of extractCalls(content, sourceGroup.callees)) {
        const firstArgument = call.args[0] || "";
        if (call.callee === "send" && firstArgument.trim() === "path") {
          continue;
        }
        if (sourceGroup.client === "app" && firstArgument.trim() === "endpoint") {
          const method = detectMethod(call.args[1]);
          for (const endpoint of extractStringObjectValues(content, "AUTH_ENDPOINTS")) {
            const path = normalizeClientPath(endpoint, sourceGroup.prefix);
            if (path) {
              calls.push({
                client: sourceGroup.client,
                method,
                path,
                source,
                line: lineOf(content, call.index)
              });
            }
          }
          continue;
        }
        const rawPath = literalValue(firstArgument);
        if (!rawPath) {
          unresolved.push({
            client: sourceGroup.client,
            callee: call.callee,
            source,
            line: lineOf(content, call.index),
            firstArgument: firstArgument.slice(0, 120)
          });
          continue;
        }
        const path = normalizeClientPath(rawPath, sourceGroup.prefix);
        if (!path) continue;
        calls.push({
          client: sourceGroup.client,
          method: detectMethod(call.args[1]),
          path,
          source,
          line: lineOf(content, call.index)
        });
      }
    }
  }
  return { calls, unresolved };
}

const openApiRoutes = extractOpenApiRoutes();
const { calls, unresolved } = extractClientCalls();
const uniqueCalls = Array.from(
  new Map(calls.map((call) => [`${call.client}:${call.method}:${call.path}:${call.source}:${call.line}`, call])).values()
);
const missingFromOpenApi = uniqueCalls.filter((call) => !routeDocumented(call, openApiRoutes));
const unexpectedUnresolvedDynamicCalls = unresolved.filter((call) => !unresolvedAllowed(call));
const missingAllowedDynamicRoutes = allowedUnresolvedCalls.flatMap((allowed) =>
  allowed.requiredRoutes
    .filter((route) => !routeDocumented({ ...route, client: allowed.client, source: allowed.source, line: 0 }, openApiRoutes))
    .map((route) => ({
      unresolved: `${allowed.source} ${allowed.firstArgument}`,
      requiredRoute: `${route.method} ${route.path}`,
      reason: allowed.reason
    }))
);
const summary = {
  checkedClientCalls: uniqueCalls.length,
  unresolvedDynamicCalls: unresolved.length,
  allowedUnresolvedDynamicCalls: unresolved.length - unexpectedUnresolvedDynamicCalls.length,
  missingFromOpenApi,
  unexpectedUnresolvedDynamicCalls,
  missingAllowedDynamicRoutes,
  unresolvedDynamicSamples: unresolved.slice(0, 12)
};

if (missingFromOpenApi.length || unexpectedUnresolvedDynamicCalls.length || missingAllowedDynamicRoutes.length) {
  console.error(JSON.stringify(summary, null, 2));
  process.exit(1);
}

console.log(JSON.stringify(summary, null, 2));
