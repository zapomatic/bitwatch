import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const client = fileURLToPath(new URL("../../../client/", import.meta.url));
const requireFromClient = createRequire(`${client}package.json`);

export const skip =
  !existsSync(`${client}node_modules/esbuild`) &&
  "client dependencies are not installed";

// Renders one element to HTML with the client's own esbuild and React. `imports`
// are import statements relative to client/src, and `element` is JSX.
export const renderClient = (imports, element) => {
  const { outputFiles } = requireFromClient("esbuild").buildSync({
    stdin: {
      contents: `
        import { renderToStaticMarkup } from "react-dom/server";
        ${imports}
        export const html = renderToStaticMarkup(${element});
      `,
      loader: "jsx",
      resolveDir: `${client}src`,
    },
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    jsx: "automatic",
    loader: { ".js": "jsx" },
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const module = { exports: {} };
  new Function("module", "exports", "require", outputFiles[0].text)(
    module,
    module.exports,
    requireFromClient
  );
  return module.exports.html;
};
