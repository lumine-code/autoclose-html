const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Autoclose insertion observer owner", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let main, editor, interrupt, early, observedFlush;
  beforeEach(async (t) => {
    observedFlush = null;
    editor = await lumine.workspace.open();
    interrupt = () => {};
    early = editor.onDidInsertText(() => interrupt());
    main = (await lumine.packages.activatePackage("autoclose-html")).mainModule;
    lumine.config.set("autoclose-html.grammars", [editor.getGrammar().scopeName]);
    const flush = main.flush.bind(main);
    t.mock.method(main, "flush", (...args) => {
      observedFlush = flush(...args);
      void observedFlush.catch(() => {});
      // Keep the scheduling wrapper fulfilled while observing the actual helper result.
    });
  });
  afterEach(() => early.dispose());

  it("ignores an emitter snapshot callback whose owner was retired by an earlier listener", async () => {
    editor.setText("<span");
    editor.setCursorBufferPosition([0, 5]);
    interrupt = () => main.deactivate();

    editor.insertText(">");
    await Promise.resolve();
    await assert.doesNotReject(observedFlush ?? Promise.resolve());

    assert.equal(main.pending.size, 0);
    assert.equal(editor.getText(), "<span>");
    main.activate();
  });

  it("does not process a retired insertion callback as a replacement activation", async () => {
    editor.setText("<span");
    editor.setCursorBufferPosition([0, 5]);
    interrupt = () => {
      main.deactivate();
      main.activate();
      interrupt = () => {};
    };

    editor.insertText(">");
    await Promise.resolve();
    if (observedFlush) await observedFlush;

    assert.equal(editor.getText(), "<span>");
    assert.equal(main.pending.size, 0);
    assert.equal(main.flush.mock.callCount(), 0);

    editor.setText("<b");
    editor.setCursorBufferPosition([0, 2]);
    editor.insertText(">");
    await Promise.resolve();
    await observedFlush;
    assert.equal(editor.getText(), "<b></b>");
  });
});
