const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Autoclose HTML cursor creation order", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let editor, main, closed;

  beforeEach(async (t) => {
    for (const method of ["openExternal", "openPath", "showItemInFolder", "openApplication"]) {
      t.mock.method(lumine.shell, method, async () => {});
    }
    t.mock.method(lumine.application, "openWindow", async () => {});
    window.attachToDOM(lumine.views.getView(lumine.workspace));
    editor = await lumine.workspace.open();
    main = (await lumine.packages.activatePackage("autoclose-html")).mainModule;
    lumine.config.set("autoclose-html.grammars", [editor.getGrammar().scopeName]);
    const close = main.closeTagsAt.bind(main);
    closed = false;
    t.mock.method(main, "closeTagsAt", (...args) => {
      close(...args);
      closed = true;
    });
  });

  afterEach(async () => {
    editor?.destroy();
    if (lumine.packages.isPackageLoaded("autoclose-html")) {
      await lumine.packages.unloadPackage("autoclose-html");
    }
    await lumine.fileWatchClient.settlePendingTeardown();
  });

  async function closesAt(positions) {
    editor.setText("<span\n<span");
    editor.setCursorBufferPosition(positions[0]);
    for (const position of positions.slice(1)) editor.addCursorAtBufferPosition(position);
    assert.deepEqual(
      editor.getCursorBufferPositions().map((p) => p.toArray()),
      positions,
    );
    editor.insertText(">");
    await conditionPromise(() => closed, "the real deferred closing pass");
    assert.equal(editor.getText(), "<span></span>\n<span></span>");
    const expected = positions.map(([row]) => [row, 6]);
    assert.deepEqual(
      editor.getCursorBufferPositions().map((p) => p.toArray()),
      expected,
    );
    assert.deepEqual(editor.getCursorBufferPosition().toArray(), expected.at(-1));
  }

  it("retains an upper primary cursor added after a lower cursor", async () => {
    await closesAt([
      [1, 5],
      [0, 5],
    ]);
  });

  it("retains ordinary top-to-bottom cursor creation", async () => {
    await closesAt([
      [0, 5],
      [1, 5],
    ]);
  });

  it("keeps a single cursor between its opening and closing tag", async () => {
    editor.setText("<span");
    editor.setCursorBufferPosition([0, 5]);
    editor.insertText(">");
    await conditionPromise(() => closed, "the single closing pass");
    assert.equal(editor.getText(), "<span></span>");
    assert.deepEqual(
      editor.getCursorBufferPositions().map((p) => p.toArray()),
      [[0, 6]],
    );
  });

  it("closes multiple tags on one row while preserving the last added cursor", async () => {
    editor.setText("<span <span");
    editor.setCursorBufferPosition([0, 11]);
    editor.addCursorAtBufferPosition([0, 5]);
    editor.insertText(">");
    await conditionPromise(() => closed, "the same-row closing pass");
    assert.equal(editor.getText(), "<span></span> <span></span>");
    assert.deepEqual(
      editor.getCursorBufferPositions().map((p) => p.toArray()),
      [
        [0, 20],
        [0, 6],
      ],
    );
    editor.undo();
    assert.equal(editor.getText(), "<span <span");
  });
});
