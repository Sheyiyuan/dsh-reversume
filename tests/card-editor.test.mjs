import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import domino from "@mixmark-io/domino";
import * as esbuild from "esbuild";

const window = domino.createWindow("<!doctype html><html><body><div id='editor'></div></body></html>");
const { document } = window;
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });

const require = createRequire(import.meta.url);
const build = await esbuild.build({
  stdin: {
    contents: `
      import { act, useState } from "react";
      import { createRoot } from "react-dom/client";
      import { CardEditor } from "./src/client/components/CardEditor.tsx";
      import { parseTypstBlocks } from "./src/shared/typst-blocks.ts";
      export { act, parseTypstBlocks };
      export function mountEditor(container, source) {
        let currentCode = source;
        function EditorHarness() {
          const [code, setCode] = useState(source);
          const changeCode = (next) => {
            currentCode = next;
            setCode(next);
          };
          return <CardEditor code={code} onChange={changeCode} experiences={[]} bullets={[]} />;
        }
        const root = createRoot(container);
        act(() => root.render(<EditorHarness />));
        return { code: () => currentCode, unmount: () => act(() => root.unmount()) };
      }
    `,
    loader: "tsx",
    resolveDir: fileURLToPath(new URL("..", import.meta.url)),
  },
  jsx: "automatic",
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  plugins: [{
    name: "node-ui-packages",
    setup(context) {
      context.onResolve({ filter: /^(?:react(?:-dom)?(?:\/.*)?|lucide-react)$/ }, ({ path }) => ({
        path: pathToFileURL(require.resolve(path)).href,
        external: true,
      }));
    },
  }],
});
const bundleUrl = `data:text/javascript;base64,${Buffer.from(build.outputFiles[0].text).toString("base64")}`;
const { act, mountEditor, parseTypstBlocks } = await import(bundleUrl);

function buildEntry(title, role = "开发") {
  return `#cventry(\n  tl: [${title}],\n  tm: [${role}],\n  tr: [],\n)[]`;
}

const original = ["== 项目", buildEntry("甲"), buildEntry("乙")].join("\n\n");
const container = document.querySelector("#editor");
const titleInput = 'input[aria-label="左上：机构或项目"]';

function openEditor(t) {
  const editor = mountEditor(container, original);
  t.after(editor.unmount);
  return editor;
}

function edit(field, value) {
  act(() => {
    field.focus();
    const valueSetter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set;
    valueSetter.call(field, value);
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}

function click(button) {
  act(() => {
    button.focus();
    button.click();
  });
}

function entryTitles(code) {
  return parseTypstBlocks(code).filter((block) => block.kind === "cventry").map((block) => block.cventry.tl);
}

test("moving a card immediately after typing carries its pending edit", (t) => {
  const editor = openEditor(t);
  const field = container.querySelectorAll(titleInput)[1];
  edit(field, "乙更新");
  assert.equal(editor.code(), original);
  click(field.closest(".rvs-card").querySelector('.rvs-card-actions button[title="上移"]'));
  assert.deepEqual(entryTitles(editor.code()), ["乙更新", "甲"]);
  assert.deepEqual(Array.from(container.querySelectorAll(titleInput), (input) => input.value), ["乙更新", "甲"]);
});

test("duplicating a card immediately after typing copies the updated text", (t) => {
  const editor = openEditor(t);
  const field = container.querySelector(titleInput);
  edit(field, "甲更新");
  assert.equal(editor.code(), original);
  click(field.closest(".rvs-card").querySelector('button[title="复制一份"]'));
  assert.deepEqual(entryTitles(editor.code()), ["甲更新", "甲更新", "乙"]);
});

test("returning to the card form preserves pending source edits", (t) => {
  const editor = openEditor(t);
  click(container.querySelector('button[title="以源码编辑此卡片"]'));
  const field = container.querySelector("textarea");
  edit(field, buildEntry("甲新源码", "负责人"));
  assert.equal(editor.code(), original);
  const formButton = Array.from(field.closest(".rvs-card").querySelectorAll("button"))
    .find((button) => button.textContent.trim() === "表单");
  click(formButton);
  assert.deepEqual(entryTitles(editor.code()), ["甲新源码", "乙"]);
  assert.equal(container.querySelector('input[aria-label="中上：角色"]').value, "负责人");
});

test("unmounting the editor publishes pending card text to the workspace draft", () => {
  const editor = mountEditor(container, original);
  const field = container.querySelector(titleInput);
  edit(field, "甲尚未防抖");
  assert.equal(editor.code(), original);
  editor.unmount();
  assert.deepEqual(entryTitles(editor.code()), ["甲尚未防抖", "乙"]);
});

test("beforeunload flushes pending card text for the workspace dirty check", (t) => {
  const editor = openEditor(t);
  edit(container.querySelector(titleInput), "甲即将关闭");
  assert.equal(editor.code(), original);
  let codeAtDirtyCheck;
  const checkDirty = () => { codeAtDirtyCheck = editor.code(); };
  window.addEventListener("beforeunload", checkDirty);
  t.after(() => window.removeEventListener("beforeunload", checkDirty));
  act(() => window.dispatchEvent(new window.Event("beforeunload", { cancelable: true })));
  assert.deepEqual(entryTitles(codeAtDirtyCheck), ["甲即将关闭", "乙"]);
});
