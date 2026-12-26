const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("autoclose-html", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let editor, workspaceElement, flush;

  // Types a `>` at `position` in `text` and waits out the microtask the package
  // defers its edit to.
  async function type(text, position) {
    editor.setText(text);
    await editor.getBuffer().getLanguageMode().atTransactionEnd?.();
    editor.setCursorBufferPosition(position ?? [0, text.length]);
    editor.insertText(">");
    await editor.getBuffer().getLanguageMode().atTransactionEnd?.();
    await flushMicrotasks();
    await Promise.all(flush.mock.calls.map((call) => call.result));
  }

  beforeEach(async (t) => {
    workspaceElement = lumine.views.getView(lumine.workspace);
    window.attachToDOM(workspaceElement);

    const pack = await lumine.packages.activatePackage("autoclose-html");
    flush = t.mock.method(pack.mainModule, "flush");
    editor = await lumine.workspace.open();

    // Drive the real grammar gate rather than depending on a grammar package
    // being installed alongside this one.
    lumine.config.set("autoclose-html.grammars", [editor.getGrammar().scopeName]);
  });

  describe("activation", () => {
    it("activates and registers its command", () => {
      assert.equal(lumine.packages.isPackageActive("autoclose-html"), true);
      const commands = lumine.commands
        .findCommands({ target: workspaceElement })
        .map((command) => command.name);
      assert.ok(commands.includes("autoclose-html:toggle"));
    });
  });

  describe("inline elements", () => {
    it("closes on the spot and leaves the cursor between the tags", async () => {
      await type("<span");
      assert.equal(editor.getText(), "<span></span>");
      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 6]);
    });

    it("closes an element it has never heard of", async () => {
      await type("<my-element");
      assert.equal(editor.getText(), "<my-element></my-element>");
    });

    it("keeps the case the tag was typed in", async () => {
      await type("<SPAN");
      assert.equal(editor.getText(), "<SPAN></SPAN>");
    });

    it("closes a tag carrying attributes", async () => {
      await type('<a href="/x"');
      assert.equal(editor.getText(), '<a href="/x"></a>');
    });
  });

  describe("block elements", () => {
    it("opens out over three lines with the cursor indented between them", async () => {
      await type("<div");
      assert.equal(editor.getText(), "<div>\n  \n</div>");
      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [1, 2]);
    });

    it("indents relative to the line the tag is on", async () => {
      await type("  <div");
      assert.equal(editor.getText(), "  <div>\n    \n  </div>");
      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [1, 4]);
    });

    it("respects the editor's tab length", async () => {
      editor.setTabLength(4);
      await type("<div");
      assert.equal(editor.getText(), "<div>\n    \n</div>");
    });

    it("honours forceInline", async () => {
      lumine.config.set("autoclose-html.forceInline", ["div"]);
      await type("<div");
      assert.equal(editor.getText(), "<div></div>");
    });

    it("honours forceBlock", async () => {
      lumine.config.set("autoclose-html.forceBlock", ["span"]);
      await type("<span");
      assert.equal(editor.getText(), "<span>\n  \n</span>");
    });
  });

  describe("existing closing tags", () => {
    it("keeps an inline closing tag when restoring the opening delimiter", async () => {
      await type("<spanhello</span>", [0, 5]);
      assert.equal(editor.getText(), "<span>hello</span>");
      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 6]);
      editor.undo();
      assert.equal(editor.getText(), "<spanhello</span>");
    });

    it("keeps block content and its existing closing tag on later lines", async () => {
      await type("<div\n  <span>hello</span>\n</div>", [0, 4]);
      assert.equal(editor.getText(), "<div>\n  <span>hello</span>\n</div>");
      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 5]);
    });

    it("does not mistake an inner element's close for the outer one", async () => {
      await type("<span<span>inner</span>", [0, 5]);
      assert.equal(editor.getText(), "<span></span><span>inner</span>");
    });

    it("finds an outer closing tag after nested same-name elements", async () => {
      await type("<span<span>inner</span>outer</span>", [0, 5]);
      assert.equal(editor.getText(), "<span><span>inner</span>outer</span>");
    });

    it("does not treat comments or quoted attributes as a closing tag", async () => {
      await type('<span<!-- </span> --><img title="</span>">', [0, 5]);
      assert.equal(editor.getText(), '<span></span><!-- </span> --><img title="</span>">');
    });

    it("skips raw script text while looking for an existing close", async () => {
      await type('<span<script>const text = "</span>";</script>', [0, 5]);
      assert.equal(editor.getText(), '<span></span><script>const text = "</span>";</script>');
    });
  });

  describe("TSX attributes", () => {
    beforeEach(async () => {
      const grammarPackage = await lumine.packages.activatePackage("language-typescript");
      await grammarPackage.resourceLoadPromise;
      lumine.grammars.assignLanguageMode(editor.getBuffer(), "source.tsx");
      await editor.getBuffer().getLanguageMode().ready;
      lumine.config.set("autoclose-html.grammars", ["source.tsx"]);
    });

    it("leaves an arrow delimiter inside an attribute expression alone", async () => {
      await type("const node = <button onClick={() =");
      assert.equal(editor.getText(), "const node = <button onClick={() =>");
    });

    it("leaves a comparison inside an attribute expression alone", async () => {
      await type("const node = <button disabled={count ");
      assert.equal(editor.getText(), "const node = <button disabled={count >");
    });

    it("closes the tag after the expression itself has finished", async () => {
      await type('const node = <button onClick={() => { return "}"; }} disabled={count > 1}');
      assert.equal(
        editor.getText(),
        'const node = <button onClick={() => { return "}"; }} disabled={count > 1}></button>',
      );
    });

    it("still closes a real nested JSX element inside an expression", async () => {
      const prefix = "const node = <div>{active && <span";
      await type(`${prefix}}</div>;`, [0, prefix.length]);
      assert.equal(editor.getText(), "const node = <div>{active && <span></span>}</div>;");
    });

    it("keeps an existing component closing tag", async () => {
      const prefix = 'const node = <Component value={{ text: ">" }}';
      await type(`${prefix}content</Component>;`, [0, prefix.length]);
      assert.equal(editor.getText(), `${prefix}>content</Component>;`);
    });
  });

  describe("parsed HTML and XML", () => {
    async function useGrammar(packageName, scopeName) {
      const grammarPackage = await lumine.packages.activatePackage(packageName);
      await grammarPackage.resourceLoadPromise;
      lumine.grammars.assignLanguageMode(editor.getBuffer(), scopeName);
      await editor.getBuffer().getLanguageMode().ready;
      lumine.config.set("autoclose-html.grammars", [scopeName]);
    }

    it("matches an existing HTML close without changing the opening tag's case", async () => {
      await useGrammar("language-html", "text.html.basic");
      await type("<SPANtext</span>", [0, 5]);
      assert.equal(editor.getText(), "<SPAN>text</span>");
    });

    it("matches an existing XML close with the same case", async () => {
      await useGrammar("language-xml", "text.xml");
      await type("<Roottext</Root>", [0, 5]);
      assert.equal(editor.getText(), "<Root>text</Root>");
    });

    it("does not match a differently cased XML closing tag", async () => {
      await useGrammar("language-xml", "text.xml");
      await type("<Roottext</root>", [0, 5]);
      assert.equal(editor.getText(), "<Root></Root>text</root>");
    });
  });

  describe("elements that take no closing tag", () => {
    it("rewrites them to close themselves", async () => {
      await type("<br");
      assert.equal(editor.getText(), "<br />");
      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 6]);
    });

    it("does not double a space that is already there", async () => {
      // Upstream tested the character after the one it meant to, so it always
      // added a space and produced `<br  />`.
      await type("<br ");
      assert.equal(editor.getText(), "<br />");
    });

    it("leaves them alone when the setting is off", async () => {
      lumine.config.set("autoclose-html.makeNeverCloseSelfClosing", false);
      await type("<br");
      assert.equal(editor.getText(), "<br>");
      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 4]);
    });

    it("keeps attributes when closing an input", async () => {
      await type('<input type="text"');
      assert.equal(editor.getText(), '<input type="text" />');
    });
  });

  describe("things that are not opening tags", () => {
    it("ignores a closing tag", async () => {
      await type("</div");
      assert.equal(editor.getText(), "</div>");
    });

    it("ignores a comment and a doctype", async () => {
      await type("<!-- a --");
      assert.equal(editor.getText(), "<!-- a -->");

      await type("<!DOCTYPE html");
      assert.equal(editor.getText(), "<!DOCTYPE html>");
    });

    it("ignores a tag that already closes itself", async () => {
      await type("<br /");
      assert.equal(editor.getText(), "<br />");
    });

    it("ignores a `>` with no tag in front of it", async () => {
      await type("a ");
      assert.equal(editor.getText(), "a >");
    });

    it("ignores a `>` inside an unterminated attribute value", async () => {
      await type('<a title="x');
      assert.equal(editor.getText(), '<a title="x>');
    });

    it("still closes a tag whose attribute value contains angle brackets", async () => {
      await type('<a title="x>y"');
      assert.equal(editor.getText(), '<a title="x>y"></a>');
    });
  });

  describe("grammar scoping", () => {
    it("does nothing in a grammar that is not listed", async () => {
      lumine.config.set("autoclose-html.grammars", ["text.html.basic"]);
      await type("<div");
      assert.equal(editor.getText(), "<div>");
    });

    it("does nothing while disabled", async () => {
      lumine.config.set("autoclose-html.enabled", false);
      await type("<div");
      assert.equal(editor.getText(), "<div>");
    });
  });

  describe("multiple cursors", () => {
    it("closes a tag at every cursor", async () => {
      editor.setText("<div\n<span");
      editor.setCursorBufferPosition([0, 4]);
      editor.addCursorAtBufferPosition([1, 5]);
      editor.insertText(">");
      await flushMicrotasks();
      await Promise.all(flush.mock.calls.map((call) => call.result));

      assert.equal(editor.getText(), "<div>\n  \n</div>\n<span></span>");
      assert.deepEqual(
        editor.getCursorBufferPositions().map((point) => point.toArray()),
        [
          [1, 2],
          [3, 6],
        ],
      );
    });

    it("keeps a cursor that closed nothing", async () => {
      editor.setText("<span\na ");
      editor.setCursorBufferPosition([0, 5]);
      editor.addCursorAtBufferPosition([1, 2]);
      editor.insertText(">");
      await flushMicrotasks();
      await Promise.all(flush.mock.calls.map((call) => call.result));

      assert.equal(editor.getText(), "<span></span>\na >");
      assert.equal(editor.getCursorBufferPositions().length, 2);
    });
  });

  describe("undo", () => {
    it("takes back the closing tag and the `>` in one step", async () => {
      await type("<div");
      assert.equal(editor.getText(), "<div>\n  \n</div>");

      editor.undo();
      assert.equal(editor.getText(), "<div");
    });
  });

  describe("the toggle command", () => {
    it("flips the enabled setting", () => {
      lumine.config.set("autoclose-html.enabled", true);
      lumine.commands.dispatch(workspaceElement, "autoclose-html:toggle");
      assert.equal(lumine.config.get("autoclose-html.enabled"), false);

      lumine.commands.dispatch(workspaceElement, "autoclose-html:toggle");
      assert.equal(lumine.config.get("autoclose-html.enabled"), true);
    });
  });

  describe("teardown", () => {
    for (const interruption of [
      "deactivation",
      "buffer change",
      "disabled setting",
      "cursor movement",
      "selection change",
    ]) {
      it(`ignores a pending parse after ${interruption}`, async (t) => {
        let finish;
        t.mock.method(
          editor,
          "analyzeSyntax",
          () =>
            new Promise((resolve) => {
              finish = () => resolve([{ position: { row: 0, column: 6 }, tag: "span" }]);
            }),
        );
        try {
          editor.setText("<span");
          editor.setCursorBufferPosition([0, 5]);
          editor.insertText(">");
          await flushMicrotasks();
          assert.equal(finish instanceof Function, true);

          if (interruption === "deactivation") {
            await lumine.packages.deactivatePackage("autoclose-html");
          } else if (interruption === "buffer change") {
            editor.insertText("x");
          } else if (interruption === "cursor movement") {
            editor.setCursorBufferPosition([0, 0]);
          } else if (interruption === "selection change") {
            editor.setSelectedBufferRange([
              [0, 0],
              [0, 3],
            ]);
          } else {
            lumine.config.set("autoclose-html.enabled", false);
          }
          finish();
          await flushMicrotasks();
          await Promise.all(flush.mock.calls.map((call) => call.result));

          assert.equal(editor.getText(), interruption === "buffer change" ? "<span>x" : "<span>");
          if (interruption === "cursor movement") {
            assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 0]);
          } else if (interruption === "selection change") {
            assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
              [0, 0],
              [0, 3],
            ]);
          }
        } finally {
          finish?.();
          await Promise.all(flush.mock.calls.map((call) => call.result));
        }
      });
    }

    it("stops closing tags once deactivated", async () => {
      await lumine.packages.deactivatePackage("autoclose-html");
      await type("<div");
      assert.equal(editor.getText(), "<div>");
    });
  });
});
