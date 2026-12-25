#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const inputPath = resolve(process.argv[2] ?? "dist-sbom/npm.cdx.json");
const policyPath = resolve("security/npm-license-policy.json");

function parseExpression(expression) {
  const tokens = expression.match(/[A-Za-z0-9.+-]+|[()]/g) ?? [];
  const compact = expression.replace(/\s+/g, "");
  if (!tokens.length || tokens.join("") !== compact) {
    throw new Error("invalid SPDX expression syntax");
  }
  let cursor = 0;
  const peek = () => tokens[cursor];
  const take = () => tokens[cursor++];

  function primary() {
    if (peek() === "(") {
      take();
      const nested = orExpression();
      if (take() !== ")") throw new Error("unmatched opening parenthesis");
      return nested;
    }
    const id = take();
    if (!id || ["AND", "OR", "WITH", ")"].includes(id)) {
      throw new Error(`expected license identifier near ${id ?? "end of expression"}`);
    }
    let exception = null;
    if (peek() === "WITH") {
      take();
      exception = take();
      if (!exception || ["AND", "OR", "WITH", ")", "("].includes(exception)) {
        throw new Error("expected exception identifier after WITH");
      }
    }
    return { kind: "license", id, exception };
  }

  function andExpression() {
    let node = primary();
    while (peek() === "AND") {
      take();
      node = { kind: "and", left: node, right: primary() };
    }
    return node;
  }

  function orExpression() {
    let node = andExpression();
    while (peek() === "OR") {
      take();
      node = { kind: "or", left: node, right: andExpression() };
    }
    return node;
  }

  const ast = orExpression();
  if (cursor !== tokens.length) throw new Error(`unexpected token ${tokens[cursor]}`);
  return ast;
}

function expressionAllowed(expression, allow, allowWith) {
  const ast = parseExpression(expression);
  function evaluate(node) {
    if (node.kind === "license") {
      return node.exception
        ? allowWith.has(`${node.id} WITH ${node.exception}`)
        : allow.has(node.id);
    }
    if (node.kind === "and") return evaluate(node.left) && evaluate(node.right);
    if (node.kind === "or") return evaluate(node.left) || evaluate(node.right);
    return false;
  }
  return evaluate(ast);
}

function main() {
  let sbom;
  let policy;
  try {
    sbom = JSON.parse(readFileSync(inputPath, "utf8"));
    policy = JSON.parse(readFileSync(policyPath, "utf8"));
  } catch (error) {
    console.error(`[npm-license-policy] Could not read the SBOM or policy: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  if (sbom.bomFormat !== "CycloneDX") {
    console.error("[npm-license-policy] Input is not a CycloneDX SBOM.");
    process.exitCode = 1;
    return;
  }

  const allow = new Set(policy.allowed ?? []);
  const allowWith = new Set(policy.allowedWith ?? []);
  const exceptions = policy.exceptions ?? {};
  const components = [
    ...(sbom.metadata?.component ? [sbom.metadata.component] : []),
    ...(sbom.components ?? []),
  ];
  const seen = new Set();
  const findings = [];
  const counts = new Map();

  for (const component of components) {
    const identity = component.purl
      ?? `${component.name ?? "unknown"}@${component.version ?? "unknown"}`;
    if (seen.has(identity)) continue;
    seen.add(identity);

    const exception = exceptions[identity]
      ?? exceptions[`${component.name ?? "unknown"}@${component.version ?? "unknown"}`];
    if (exception?.reason && exception?.license) {
      try {
        if (expressionAllowed(exception.license, allow, allowWith)) {
          counts.set(exception.license, (counts.get(exception.license) ?? 0) + 1);
          continue;
        }
      } catch {
        // Invalid exceptions fail closed below.
      }
    }

    const licenses = component.licenses ?? [];
    if (!licenses.length) {
      findings.push({ component: identity, license: "NOASSERTION", reason: "license metadata is missing" });
      continue;
    }

    const accepted = [];
    const rejected = [];
    for (const entry of licenses) {
      const expression = entry.expression
        ?? entry.license?.id
        ?? entry.license?.name
        ?? null;
      if (!expression) {
        rejected.push("NOASSERTION");
        continue;
      }
      try {
        if (expressionAllowed(expression, allow, allowWith)) accepted.push(expression);
        else rejected.push(expression);
      } catch (error) {
        rejected.push(`${expression} (invalid SPDX expression: ${error.message})`);
      }
    }

    if (rejected.length || !accepted.length) {
      findings.push({
        component: identity,
        license: [...accepted, ...rejected].join(" AND ") || "NOASSERTION",
        reason: rejected.length
          ? "at least one declared license expression is outside the allow-list"
          : "no declared license expression satisfies the allow-list",
      });
    } else {
      for (const license of accepted) {
        counts.set(license, (counts.get(license) ?? 0) + 1);
      }
    }
  }

  console.log(`[npm-license-policy] reviewed ${seen.size} unique components`);
  for (const [license, count] of [...counts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`  ${license}: ${count}`);
  }
  if (findings.length) {
    console.error(`[npm-license-policy] ${findings.length} component(s) require explicit review:`);
    for (const finding of findings) {
      console.error(`  - ${finding.component}: ${finding.license} — ${finding.reason}`);
    }
    process.exitCode = 1;
  } else {
    console.log("[npm-license-policy] all component license expressions satisfy the allow-list.");
  }
}

main();
