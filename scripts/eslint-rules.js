const VALID_BUTTON_TYPES = new Set(["button", "submit", "reset"]);

export const jsxUsesVars = {
  meta: {
    type: "problem",
    docs: {
      description: "Prevent variables used in JSX from being marked as unused",
    },
    schema: [],
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        let name = node.name;
        if (name.type === "JSXIdentifier") {
          if (/^[a-z]/.test(name.name)) {
            return;
          }
          context.sourceCode.markVariableAsUsed(name.name, node);
          return;
        }
        while (name.type === "JSXMemberExpression") {
          name = name.object;
        }
        if (name.type === "JSXIdentifier") {
          context.sourceCode.markVariableAsUsed(name.name, node);
        }
      },
    };
  },
};

export const buttonHasType = {
  meta: {
    type: "problem",
    docs: {
      description: "Require an explicit type attribute on <button> elements",
    },
    schema: [],
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "button") {
          return;
        }
        const typeAttr = node.attributes.find(
          (attr) =>
            attr.type === "JSXAttribute" &&
            attr.name.type === "JSXIdentifier" &&
            attr.name.name === "type"
        );
        if (!typeAttr) {
          context.report({
            node,
            message: "Missing an explicit type attribute for button",
          });
          return;
        }
        const value = typeAttr.value;
        if (
          value?.type !== "Literal" ||
          typeof value.value !== "string" ||
          !VALID_BUTTON_TYPES.has(value.value)
        ) {
          context.report({
            node: typeAttr,
            message: 'Button type must be "button", "submit", or "reset"',
          });
        }
      },
    };
  },
};

export default {
  rules: {
    "jsx-uses-vars": jsxUsesVars,
    "button-has-type": buttonHasType,
  },
};
