import { fileURLToPath } from "node:url";

// Module hooks for the tests, standing in for what Vite does in the app's build:
// a stylesheet a component imports loads as nothing, an asset imported with ?url is its file's path,
// and import.meta.env is Vite's object for a test run (no VITE_* variables), so code that reads it runs under Node as it does in the app.
const ENV = JSON.stringify({ DEV: true, PROD: false, MODE: "test", BASE_URL: "/", SSR: false });

export async function resolve(specifier, context, next) {
  if (/\.css(\?.*)?$/.test(specifier)) return { url: "data:text/javascript,", shortCircuit: true };
  // tsx may have dropped the ?url already; a .wasm is only ever imported for its path here.
  if (/\.wasm(\?url)?$/.test(specifier)) {
    const file = fileURLToPath((await next(specifier.replace(/\?url$/, ""), context)).url);
    // The trailing comment swallows the "?url" tsx puts back on the URL.
    return { url: `data:text/javascript,export default ${encodeURIComponent(JSON.stringify(file))};//`, shortCircuit: true };
  }
  return next(specifier, context);
}

export async function load(url, context, next) {
  const out = await next(url, context);
  if (!url.includes("/src/") || out.source == null) return out;
  const text = typeof out.source === "string" ? out.source : Buffer.from(out.source).toString("utf8");
  if (!text.includes("import.meta.env")) return out;
  return { ...out, source: text.replaceAll("import.meta.env", `(${ENV})`) };
}
