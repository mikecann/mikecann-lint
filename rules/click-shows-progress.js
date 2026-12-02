// Every click shows something at once, and nothing can be pressed twice while
// it works (Mike's standing order, 7 Nov 2026; Sammy Cam stuck on "sending...",
// a Cannvas tap that did nothing, Threadbear's approval buttons). This catches
// the mechanical part: a click or press that starts async work on a control
// that never disables. With type information it also sees named handlers
// (`onClick={save}`) and calls whose promise is thrown away (`void save()`).

const EVENTS = new Set(["onClick", "onPress"]);
// Props that show a control is busy or can't be pressed again.
const BUSY_PROPS = new Set(["disabled", "aria-disabled", "aria-busy", "loading", "isLoading", "pending", "busy", "isDisabled", "isPending", "isBusy", "inert"]);
const FUNCTIONS = new Set(["ArrowFunctionExpression", "FunctionExpression"]);

function typeServices(context) {
  const services = context.sourceCode.parserServices;
  if (!services?.program || !services.esTreeNodeToTSNodeMap) return null;
  const checker = services.program.getTypeChecker();
  const typeOf = (node) => checker.getNonNullableType(checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node)));
  // The type the prop asks for: a component whose handler prop returns a
  // promise awaits it and shows its own progress.
  const expectsAsync = (expression) => {
    const wanted = checker.getContextualType(services.esTreeNodeToTSNodeMap.get(expression));
    if (!wanted) return false;
    const options = wanted.isUnion() ? wanted.types : [wanted];
    return options.some((t) => t.getCallSignatures().some((s) => isThenable(s.getReturnType())));
  };
  // Whether the left of `a ?? b` or `a || b` can hand on to `b`: a function
  // is never nullish or falsy.
  const fallsThrough = (left, operator) => {
    const type = checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(left));
    const parts = type.isUnion() ? type.types : [type];
    return parts.some((t) => {
      const name = checker.typeToString(t);
      if (["null", "undefined", "void", "any", "unknown"].includes(name) || t.isTypeParameter?.()) return true;
      return operator === "||" && t.getCallSignatures().length === 0;
    });
  };
  return { typeOf, expectsAsync, fallsThrough };
}

function isThenable(type) {
  if (!type) return false;
  if (type.isUnion?.()) return type.types.some(isThenable);
  const then = type.getProperty?.("then");
  return Boolean(then);
}

// Client-side navigation shows itself: react-router's navigate returns
// void | Promise<void>.
function isNavigate(type) {
  return (type.aliasSymbol?.name ?? type.getSymbol()?.name) === "NavigateFunction";
}

function returnsThenable(types, node) {
  if (!types) return false;
  return types.typeOf(node).getCallSignatures().some((s) => isThenable(s.getReturnType()));
}

// A call whose promise is dropped: `save()` or `void save()`.
function startsAsync(types, expression) {
  if (!expression) return false;
  if (expression.type === "AwaitExpression") return true;
  const voided = expression.type === "UnaryExpression" && expression.operator === "void";
  let call = voided ? expression.argument : expression;
  if (call.type === "ChainExpression") call = call.expression;
  if (call.type !== "CallExpression") return false;
  if (!types) return voided; // untyped: only an explicit `void call()`
  if (isNavigate(types.typeOf(call.callee))) return false;
  return isThenable(types.typeOf(call));
}

function handlerStartsAsync(types, handler) {
  if (FUNCTIONS.has(handler.type)) {
    if (handler.async) return true;
    if (handler.body.type !== "BlockStatement") return startsAsync(types, handler.body);
    return handler.body.body.some((s) => s.type === "ExpressionStatement" && startsAsync(types, s.expression));
  }
  if (handler.type === "Identifier" || handler.type === "MemberExpression") return returnsThenable(types, handler);
  return branches(types, handler).some((b) => handlerStartsAsync(types, b));
}

// The handlers a `cond ? a : b`, `cond && a`, `a ?? b`, `a || b` or `a?.b`
// handler can be.
function branches(types, handler) {
  if (handler.type === "ConditionalExpression") return [handler.consequent, handler.alternate];
  if (handler.type === "LogicalExpression") {
    if (handler.operator === "&&") return [handler.right];
    if (types && !types.fallsThrough(handler.left, handler.operator)) return [handler.left];
    return [handler.left, handler.right];
  }
  if (handler.type === "ChainExpression") return [handler.expression];
  return [];
}

// The component can only await the work if the handler returns its promise.
function handsOverPromise(types, handler) {
  const options = branches(types, handler);
  if (options.length) return options.every((b) => !handlerStartsAsync(types, b) || handsOverPromise(types, b));
  if (!FUNCTIONS.has(handler.type)) return true;
  if (handler.async) return true;
  return handler.body.type !== "BlockStatement" && !(handler.body.type === "UnaryExpression" && handler.body.operator === "void");
}

function showsBusy(opening) {
  return opening.attributes.some(
    (a) => a.type === "JSXSpreadAttribute" || (a.name?.type === "JSXIdentifier" && BUSY_PROPS.has(a.name.name)),
  );
}

export default {
  meta: {
    type: "problem",
    docs: { description: "A click that starts async work shows progress and can't be pressed twice" },
    schema: [],
    messages: {
      progress:
        "This {{event}} starts async work, but the control never disables, so it looks idle while it waits and can be pressed twice. Show something at once: keep a pending state and pass disabled (plus a spinner) until the work settles, or make the change optimistic. If it really is instant, say so in an eslint-disable comment.",
    },
  },
  create(context) {
    const types = typeServices(context);
    return {
      JSXAttribute(node) {
        if (node.name.type !== "JSXIdentifier" || !EVENTS.has(node.name.name)) return;
        if (node.value?.type !== "JSXExpressionContainer") return;
        if (showsBusy(node.parent)) return;
        const handler = node.value.expression;
        if (!handlerStartsAsync(types, handler)) return;
        if (types?.expectsAsync(handler) && handsOverPromise(types, handler)) return;
        context.report({ node, messageId: "progress", data: { event: node.name.name } });
      },
    };
  },
};
