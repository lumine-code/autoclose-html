const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

describe("autoclose-html with no grammar", () => {
  let editor, main;
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-html");
    main = (await lumine.packages.activatePackage(path.resolve(__dirname, "../.."))).mainModule;
    editor = await lumine.workspace.open("null-grammar.html");
  });
  afterEach(() => editor?.destroy());

  it("ignores None even if its scope is configured and drops a queued insertion", async () => {
    const grammar = editor.getGrammar();
    const scopes = lumine.config.get("autoclose-html.grammars");
    lumine.config.set("autoclose-html.grammars", [
      ...scopes,
      lumine.grammars.nullGrammar.scopeName,
    ]);
    try {
      editor.setText("<div");
      editor.setCursorBufferPosition([0, 4]);
      editor.insertText(">");
      editor.setGrammar(lumine.grammars.nullGrammar);
      await flushMicrotasks();
      assert.equal(editor.getText(), "<div>");
      assert.equal(main.handlesGrammar(editor), false);
      editor.setGrammar(grammar);
      assert.equal(main.handlesGrammar(editor), true);
    } finally {
      lumine.config.set("autoclose-html.grammars", scopes);
    }
  });

  it("retires a queued insertion across None and accepts fresh typing after grammar restoration", async (t) => {
    const grammar = editor.getGrammar();
    editor.setText("<div");
    editor.setCursorBufferPosition([0, 4]);
    editor.insertText(">");
    const analyze = t.mock.method(editor, "analyzeSyntax");
    editor.setGrammar(lumine.grammars.nullGrammar);
    editor.setGrammar(grammar);
    await flushMicrotasks();
    assert.equal(analyze.mock.callCount(), 0);
    assert.equal(editor.getText(), "<div>");
    editor.setText("<span");
    editor.setCursorBufferPosition([0, 5]);
    await editor.whenGrammarSettled();
    editor.insertText(">");
    await conditionPromise(() => editor.getText() === "<span></span>");
    assert.equal(analyze.mock.callCount(), 1);
  });
});
