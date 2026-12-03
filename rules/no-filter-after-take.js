// A Convex query's `.take(N)` stops at N rows, so filtering, searching or
// counting what it returned silently misses every row past the cap. Let's
// Build It fixed this four times (#201, #225, #413, #431) before writing it
// into its AGENTS.md, and a review on 3 Oct 2026 found another: a `.take(100)`
// count that could over-grant credits. Earshot had
// `.take(MAX_CONTACTS).filter((c) => !c.goneAt)` in five places, Walkies
// counted account deletions that stopped at 1000 without saying so.
//
// It's the workaround `@convex-dev/no-collect-in-query` pushes towards: swap
// `.collect()` for `.take(1000)` and the rule goes quiet, but the bug is the
// same one, just past row 1000.
//
// Flags `.filter`, `.find`, `.some`, `.every`, `.reduce` and a `.length`
// used as a count, on the awaited result of a Convex query's `.take(N)`,
// chained straight on or through a variable. A read of `.take(cap + 1)`
// whose length is compared with something is handled past the cap. A length
// that's compared
// (`rows.length > cap` after `.take(cap + 1)`, a full batch meaning there's
// more, `=== 0`) or used as a position passes, as does the length of a batch
// the function works through (deleting or scheduling each row: that's how
// many it did), `.find((r) => r._id !== skip)`, which the extra row covers,
// and searching a few rows (25 at most) that share an exact index key.

const SEARCHES = new Set(["filter", "find", "findIndex", "findLast", "findLastIndex", "some", "every", "reduce"]);
const QUERY_TYPES = new Set(["OrderedQuery", "Query", "QueryInitializer"]);
const COMPARISONS = new Set([">", ">=", "<", "<=", "===", "!==", "==", "!="]);
const FUNCTIONS = new Set(["ArrowFunctionExpression", "FunctionExpression", "FunctionDeclaration"]);
const WRITES = new Set(["delete", "patch", "replace", "insert", "runAfter", "runAt", "runMutation", "runAction", "send"]);

// Whether a subtree calls something that writes: `ctx.db.delete(...)`,
// `ctx.scheduler.runAfter(...)`, a machine's `send(...)`.
function writes(node) {
  let found = false;
  const visit = (n) => {
    if (found || !n || typeof n.type !== "string") return;
    if (n.type === "CallExpression" && n.callee.type === "MemberExpression" && !n.callee.computed && WRITES.has(n.callee.property.name)) {
      found = true;
      return;
    }
    for (const key of Object.keys(n)) {
      if (key === "parent") continue;
      const v = n[key];
      if (Array.isArray(v)) v.forEach(visit);
      else if (v && typeof v.type === "string") visit(v);
    }
  };
  visit(node);
  return found;
}

// Whether a subtree awaits anything: per-row work such as a helper that writes.
function awaits(node) {
  let found = false;
  const visit = (n) => {
    if (found || !n || typeof n.type !== "string" || (n !== node && ["ArrowFunctionExpression", "FunctionExpression"].includes(n.type))) return;
    if (n.type === "AwaitExpression") found = true;
    for (const key of Object.keys(n)) {
      if (key === "parent" || found) continue;
      const v = n[key];
      if (Array.isArray(v)) v.forEach(visit);
      else if (v && typeof v.type === "string") visit(v);
    }
  };
  visit(node);
  return found;
}

// `for (const r of rows) { await ... }`, `rows.map((r) => ctx.db.delete(r._id))`,
// `ctx.runMutation(purge, { ids: rows.map((r) => r._id) })`.
function worksThrough(id) {
  for (let at = id; at.parent && !FUNCTIONS.has(at.parent.type); at = at.parent) {
    const up = at.parent;
    if (up.type === "CallExpression" && up.arguments.includes(at) && up.callee.type === "MemberExpression" && WRITES.has(up.callee.property.name)) return true;
  }
  const up = id.parent;
  if (up.type === "ForOfStatement" && up.right === id) return writes(up.body) || awaits(up.body);
  if (up.type === "MemberExpression" && up.object === id && !up.computed) {
    const name = up.property.name;
    const call = up.parent;
    if (["map", "forEach"].includes(name) && call.type === "CallExpression" && call.callee === up) return writes(call.arguments[0]);
    // `for (const [i, r] of rows.entries())`
    if (name === "entries" && call.type === "CallExpression" && call.parent.type === "ForOfStatement" && call.parent.right === call) return writes(call.parent.body) || awaits(call.parent.body);
  }
  return false;
}

function isTake(node) {
  return (
    node.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    !node.callee.computed &&
    node.callee.property.type === "Identifier" &&
    node.callee.property.name === "take"
  );
}

// `ctx.db.query(...)` or `db.query(...)` somewhere down the chain.
function chainHasDbQuery(node) {
  let at = node.callee.object;
  while (at) {
    if (at.type === "CallExpression") {
      const callee = at.callee;
      if (callee.type === "MemberExpression" && !callee.computed && callee.property.name === "query") {
        const db = callee.object;
        if ((db.type === "Identifier" && db.name === "db") || (db.type === "MemberExpression" && !db.computed && db.property.name === "db")) return true;
      }
      at = callee.type === "MemberExpression" ? callee.object : null;
    } else if (at.type === "MemberExpression") at = at.object;
    else if (at.type === "ChainExpression" || at.type === "TSNonNullExpression") at = at.expression;
    else return false;
  }
  return false;
}

function budgeted(take) {
  const n = take.arguments[0];
  return n?.type === "BinaryExpression" && (n.operator === "+" || n.operator === "-");
}

// `.withIndex("by_email", (q) => q.eq("email", email)).take(10)`: a handful
// of rows sharing an exact key (duplicates of an email, rows at one
// timestamp). Searching those is a lookup, not a capped scan.
const SMALL = 25;
function exactKeyLookup(context, take) {
  const n = take.arguments[0];
  if (n?.type !== "Literal" || typeof n.value !== "number" || n.value > SMALL) return false;
  for (let at = take.callee.object; at?.type === "CallExpression" || at?.type === "MemberExpression"; at = at.type === "CallExpression" ? at.callee : at.object) {
    if (at.type !== "CallExpression" || at.callee.type !== "MemberExpression" || at.callee.property.name !== "withIndex") continue;
    const range = at.arguments[1];
    if (!range) return false;
    const text = context.sourceCode.getText(range);
    return /\.eq\(/.test(text) && !/\.(gt|gte|lt|lte)\(/.test(text);
  }
  return false;
}

// With types: `take` is Convex's own, declared on its OrderedQuery. Null when
// types can't say (none, or any), so the chain decides.
function typedConvexTake(context, node) {
  const services = context.sourceCode.parserServices;
  if (!services?.program || !services.esTreeNodeToTSNodeMap) return null;
  const checker = services.program.getTypeChecker();
  const symbol = checker.getSymbolAtLocation(services.esTreeNodeToTSNodeMap.get(node.callee.property));
  const decls = symbol?.declarations ?? [];
  if (decls.length === 0) return null;
  return decls.some((d) => {
    const owner = d.parent?.name?.text;
    return QUERY_TYPES.has(owner) && /[\\/]convex[\\/]/.test(d.getSourceFile().fileName);
  });
}

export default {
  meta: {
    type: "problem",
    docs: { description: "No filtering or counting the rows of a capped Convex .take(N)" },
    schema: [],
    messages: {
      search:
        "`.{{method}}` on the rows of `.take({{cap}})` never sees the rows past the cap, so it silently misses them (Let's Build It #201, #225, #413, #431; an undercount that could over-grant credits). Filter in the index instead (a withIndex range, or a new index on the field you filter by), or paginate. If a capped read is really what you want, take cap + 1 and say what happens past the cap. Swapping in .collect() just trades this for no-collect-in-query.",
      count:
        "Counting with `.length` on the rows of `.take({{cap}})` stops at {{cap}} without saying so (Walkies' deletion counts stopped at 1000; Let's Build It found a `.take(100)` undercount that could over-grant credits). Keep a count on a row you update as you write, use a range on an index, or paginate. If a capped count is really what you want, take cap + 1 and compare: `const more = rows.length > cap`.",
    },
  },
  create(context) {
    // Whether a use of `.length` is a check, not a count.
    const lengthIsCheck = (member, take) => {
      // `.take(1)`'s length is only ever 0 or 1: whether there's any.
      if (take.arguments[0]?.type === "Literal" && take.arguments[0].value === 1) return true;
      // `.take(cap + 1)`, `.take(upTo - n)`: the cap is worked out on purpose,
      // so its length is the cap check or what's left of a budget.
      if (budgeted(take)) return true;
      // `rows[rows.length - 1]`, `.take(left - rows.length)`, `.slice(rows.length)`:
      // a position or what's left of a budget, not a count of matches.
      for (let at = member; at.parent && !FUNCTIONS.has(at.parent.type); at = at.parent) {
        const up = at.parent;
        if (up.type === "MemberExpression" && up.computed && up.property === at) return true;
        if (up.type === "CallExpression" && up.arguments.includes(at) && up.callee.type === "MemberExpression" && ["take", "slice", "splice", "at"].includes(up.callee.property.name)) return true;
        if (up.type !== "BinaryExpression" && up.type !== "LogicalExpression" && up.type !== "UnaryExpression") break;
      }
      // `rows.length + adding > cap` is still a comparison with the cap.
      while (member.parent.type === "BinaryExpression" && (member.parent.operator === "+" || member.parent.operator === "-")) member = member.parent;
      // `!rows.length`, `if (rows.length || other.length)`, `rows.length && ...`
      let test = member;
      while (test.parent.type === "LogicalExpression") test = test.parent;
      const parent = test.parent;
      if (parent.type === "UnaryExpression" && parent.operator === "!") return true;
      if ((parent.type === "IfStatement" || parent.type === "ConditionalExpression" || parent.type === "WhileStatement") && parent.test === test) return true;
      if (test !== member && member.parent.left === member) return true;
      // Compared with something (`rows.length > cap`, `=== batchSize`,
      // `< required`): a check against a number at or under the cap, not a
      // count that leaves the function.
      if (member.parent.type === "BinaryExpression" && COMPARISONS.has(member.parent.operator)) return true;
      // Clamped: `Math.min(rows.length, cap)`.
      const call = member.parent;
      return call.type === "CallExpression" && call.callee.type === "MemberExpression" && call.callee.object.name === "Math" && ["min", "max"].includes(call.callee.property.name);
    };

    // `.find((i) => i._id !== exclude)` on `.take(n + 1)`: skips one known
    // row, which the extra row covers.
    const skipsOne = (member, take) => {
      const fn = member.parent.type === "CallExpression" && member.parent.callee === member ? member.parent.arguments[0] : null;
      if (!fn || !FUNCTIONS.has(fn.type) || fn.params[0]?.type !== "Identifier") return false;
      const arg = take.arguments[0];
      if (arg?.type === "Literal" && arg.value === 1) return false;
      const body = fn.body.type === "BlockStatement" ? (fn.body.body.length === 1 && fn.body.body[0].type === "ReturnStatement" ? fn.body.body[0].argument : null) : fn.body;
      if (body?.type !== "BinaryExpression" || (body.operator !== "!==" && body.operator !== "!=")) return false;
      const isId = (n) => n.type === "MemberExpression" && !n.computed && n.object.type === "Identifier" && n.object.name === fn.params[0].name && n.property.name === "_id";
      return isId(body.left) || isId(body.right);
    };

    const checkUse = (member, take, processed) => {
      if (member.type !== "MemberExpression" || member.computed || member.property.type !== "Identifier") return;
      const method = member.property.name;
      const cap = take.arguments[0] ? context.sourceCode.getText(take.arguments[0]) : "N";
      if (SEARCHES.has(method)) {
        if (!skipsOne(member, take)) context.report({ node: member.property, messageId: "search", data: { method, cap } });
      } else if (method === "length" && !processed && !lengthIsCheck(member, take))
        context.report({ node: member.property, messageId: "count", data: { cap } });
    };

    return {
      CallExpression(node) {
        if (!isTake(node)) return;
        const awaited = node.parent;
        if (awaited.type !== "AwaitExpression") return;
        const typed = typedConvexTake(context, node);
        if (typed === false || (typed === null && !chainHasDbQuery(node))) return;
        if (exactKeyLookup(context, node)) return;

        const parent = awaited.parent;
        if (parent.type === "MemberExpression" && parent.object === awaited) {
          checkUse(parent, node, false);
          return;
        }
        if (parent.type !== "VariableDeclarator" || parent.init !== awaited || parent.id.type !== "Identifier") return;
        const [variable] = context.sourceCode.getDeclaredVariables(parent);
        if (!variable) return;
        // Reassigned later: can't tell which rows a use sees.
        if (variable.references.some((r) => r.isWrite() && r.identifier !== parent.id)) return;
        const reads = variable.references.filter((r) => r.identifier !== parent.id).map((r) => r.identifier);
        // A batch the function works through (deleting, patching or
        // scheduling each row): its length is how many it did, not a count.
        const processed = reads.some((id) => worksThrough(id));
        // `.take(cap + 1)` whose length is then compared with something: the
        // read past the cap is handled, so what follows sees every row.
        if (budgeted(node) && reads.some((id) => id.parent.type === "MemberExpression" && id.parent.property.name === "length" && id.parent.parent.type === "BinaryExpression" && COMPARISONS.has(id.parent.parent.operator))) return;
        for (const id of reads)
          if (id.parent.type === "MemberExpression" && id.parent.object === id) checkUse(id.parent, node, processed);
      },
    };
  },
};
