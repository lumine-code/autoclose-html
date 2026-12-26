const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Autoclose fallback long tag names", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let main, editor;
  beforeEach(async () => {
    editor = await lumine.workspace.open();
    main = (await lumine.packages.activatePackage("autoclose-html")).mainModule;
    lumine.config.set("autoclose-html.grammars", [editor.getGrammar().scopeName]);
  });

  it("keeps a long explicit self-closing tag unchanged through actual insertion", async (t) => {
    const name = "a".repeat(1000),
      opening = `<${name}/`;
    editor.setText(opening);
    editor.setCursorBufferPosition([0, opening.length]);
    let finished = false;
    const close = main.closeTagsAt.bind(main);
    t.mock.method(main, "closeTagsAt", (...args) => {
      close(...args);
      finished = true;
    });

    editor.insertText(">");
    await conditionPromise(() => finished, "the real deferred closing pass");

    assert.equal(editor.getText(), opening + ">");
    assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, opening.length + 1]);
    editor.undo();
    assert.equal(editor.getText(), opening);
  });
});
