const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Autoclose HTML asynchronous plan lifetime", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let editor, main, release, pending, request;

  beforeEach(async (t) => {
    main = (await lumine.packages.activatePackage("autoclose-html")).mainModule;
    editor = await lumine.workspace.open();
    lumine.config.set("autoclose-html.grammars", [editor.getGrammar().scopeName]);
    editor.setText("<span");
    editor.setCursorBufferPosition([0, 5]);
    const flush = main.flush.bind(main);
    t.mock.method(main, "flush", (...args) => (pending = flush(...args)));
    t.mock.method(editor, "analyzeSyntax", (_module, _method, _params, options) => {
      request = options;
      return new Promise((resolve) => {
        release = () => resolve([{ position: { row: 0, column: 6 }, tag: "span" }]);
      });
    });
  });

  afterEach(async () => {
    release?.();
    await pending;
    editor?.destroy();
    await lumine.packages.deactivatePackage("autoclose-html");
    release = pending = request = null;
  });

  async function start() {
    editor.insertText(">");
    await Promise.resolve();
    assert.ok(editor.analyzeSyntax.mock.callCount() > 0);
  }

  it("does not write into an editor made read-only while parsing", async () => {
    await start();
    editor.setReadOnly(true);
    release();
    await pending;
    assert.equal(editor.getText(), "<span>");
  });

  it("ignores an insertion whose text changed before the deferred plan started", async () => {
    editor.insertText(">");
    editor.insertText("x");
    await Promise.resolve();
    release?.();
    await pending;
    assert.equal(editor.getText(), "<span>x");
    assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 7]);
    assert.equal(editor.analyzeSyntax.mock.callCount(), 0);
  });

  it("cancels a syntax request when its package is deactivated", async () => {
    await start();
    await lumine.packages.deactivatePackage("autoclose-html");
    assert.equal(request?.signal?.aborted, true);
    release();
    await pending;
    assert.equal(editor.getText(), "<span>");
  });

  it("ignores an insertion whose cursor moved before the deferred plan started", async () => {
    editor.insertText(">");
    editor.setCursorBufferPosition([0, 0]);
    await Promise.resolve();
    release?.();
    await pending;
    assert.equal(editor.getText(), "<span>");
    assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 0]);
    assert.equal(editor.analyzeSyntax.mock.callCount(), 0);
  });

  it("closes a pasted delimiter while retaining cursors that received different text", async (t) => {
    editor.analyzeSyntax.mock.restore();
    const analyze = t.mock.method(editor, "analyzeSyntax");
    editor.setText("<span\n<span");
    editor.setCursorBufferPosition([0, 5]);
    editor.addCursorAtBufferPosition([1, 5]);
    await editor.pasteText({
      autoIndent: false,
      clipboard: {
        readWithMetadata: () => ({
          text: "x\n>",
          metadata: { selections: [{ text: "x" }, { text: ">" }] },
        }),
      },
    });
    release?.();
    await pending;
    assert.equal(editor.getText(), "<spanx\n<span></span>");
    assert.deepEqual(
      editor.getCursorBufferPositions().map((position) => position.toArray()),
      [
        [0, 6],
        [1, 6],
      ],
    );
    assert.ok(analyze.mock.callCount() > 0);
  });

  it("retains a later mixed-paste cursor shifted by a closing tag on the same row", async () => {
    editor.analyzeSyntax.mock.restore();
    editor.setText("<span <span");
    editor.setCursorBufferPosition([0, 5]);
    editor.addCursorAtBufferPosition([0, 11]);
    await editor.pasteText({
      autoIndent: false,
      clipboard: {
        readWithMetadata: () => ({
          text: ">\nx",
          metadata: { selections: [{ text: ">" }, { text: "x" }] },
        }),
      },
    });
    await pending;
    assert.equal(editor.getText(), "<span></span> <spanx");
    assert.deepEqual(
      editor.getCursorBufferPositions().map((position) => position.toArray()),
      [
        [0, 6],
        [0, 20],
      ],
    );
    editor.undo();
    assert.equal(editor.getText(), "<span <span");
  });

  it("cancels a syntax request when its editor closes", async () => {
    await start();
    editor.destroy();
    assert.equal(request?.signal?.aborted, true);
  });

  it("cancels a syntax request after an intervening edit", async () => {
    await start();
    editor.insertText("x");
    assert.equal(request?.signal?.aborted, true);
    release();
    await pending;
    assert.equal(editor.getText(), "<span>x");
  });

  it("discards a plan after tag closing rules change", async () => {
    await start();
    lumine.config.set("autoclose-html.neverClose", ["span"]);
    release();
    await pending;
    assert.equal(editor.getText(), "<span>");
  });
});
