const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { openingTagBefore, maskQuotedValues } = require("../../lib/tag-scanner");
const { isInline, isNeverClosed, VOID_ELEMENTS } = require("../../lib/tags");

describe("tag-scanner", () => {
  // Every case passes the column *after* the `>`, which is where the cursor
  // sits once the character has been typed.
  function tagIn(line) {
    return openingTagBefore(line, line.length);
  }

  describe("maskQuotedValues", () => {
    it("blanks a quoted value while preserving length", () => {
      assert.equal(maskQuotedValues('<a b="cd">'), '<a b="  ">');
      assert.equal(maskQuotedValues("<a b='cd'>"), "<a b='  '>");
    });

    it("leaves the other quote character alone inside a value", () => {
      assert.equal(maskQuotedValues(`<a b="it's">`), '<a b="    ">');
    });

    it("returns null when a quote is left open", () => {
      assert.equal(maskQuotedValues('<a b="cd'), null);
    });
  });

  describe("openingTagBefore", () => {
    it("finds a bare tag", () => {
      assert.equal(tagIn("<div>"), "div");
      assert.equal(tagIn("<span>"), "span");
    });

    it("finds a tag carrying attributes", () => {
      assert.equal(tagIn('<div class="a b" id="c">'), "div");
    });

    it("finds the last tag on a line", () => {
      assert.equal(tagIn("<div><span>"), "span");
    });

    it("keeps the case the tag was written in", () => {
      assert.equal(tagIn("<DIV>"), "DIV");
    });

    it("accepts names with digits, hyphens and colons", () => {
      assert.equal(tagIn("<h1>"), "h1");
      assert.equal(tagIn("<my-element>"), "my-element");
      assert.equal(tagIn("<svg:rect>"), "svg:rect");
    });

    it("rejects a closing tag", () => {
      assert.equal(tagIn("</div>"), null);
    });

    it("rejects a comment, a doctype and a processing instruction", () => {
      assert.equal(tagIn("<!-- a -->"), null);
      assert.equal(tagIn("<!DOCTYPE html>"), null);
      assert.equal(tagIn("<?xml version='1.0'?>"), null);
    });

    it("rejects a tag that already closes itself", () => {
      assert.equal(tagIn("<br />"), null);
      assert.equal(tagIn("<br/>"), null);
    });

    it("rejects a line whose cursor is not just past a `>`", () => {
      assert.equal(openingTagBefore("<div>", 3), null);
    });

    it("ignores `<` and `>` inside a quoted attribute value", () => {
      // Upstream searched for the last `<` before looking at quotes, so the
      // `<` inside the value won and the tag was missed.
      assert.equal(tagIn('<a title="x<y">'), "a");
      assert.equal(tagIn('<a title="x>y">'), "a");
    });

    it("rejects a `>` that is itself inside an unterminated value", () => {
      assert.equal(tagIn('<a title="x>'), null);
    });

    it("rejects a `>` with no `<` in front of it at all", () => {
      // Upstream indexed with a raw -1 here, so `substr(-1)` quietly handed the
      // regex the final character instead of bailing out.
      assert.equal(tagIn("a >"), null);
      assert.equal(tagIn(">"), null);
    });

    it("ignores an arrow inside an open JSX attribute expression", () => {
      const text = "<button onClick={() =>";
      assert.equal(openingTagBefore(text, text.length, { jsx: true }), null);
    });

    it("finds the final delimiter after nested JSX attribute expressions", () => {
      const text = '<button onClick={() => { return "}"; }} disabled={count > 1}>';
      assert.equal(openingTagBefore(text, text.length, { jsx: true }), "button");
    });

    it("ignores braces and delimiters inside JSX strings, templates and comments", () => {
      for (const text of [
        '<button value={"\\"} >"}>',
        "<button value={`text > ${count}`}>",
        '<button callback={() => { /* } > */ return "ok"; }}>',
      ]) {
        assert.equal(openingTagBefore(text, text.length, { jsx: true }), "button");
      }
    });

    it("keeps braces in ordinary HTML attribute values unchanged", () => {
      assert.equal(tagIn("<a data-value={text>"), "a");
    });
  });

  describe("isInline", () => {
    it("treats block elements as block", () => {
      assert.equal(isInline("div"), false);
      assert.equal(isInline("ul"), false);
      assert.equal(isInline("li"), false);
      assert.equal(isInline("table"), false);
      assert.equal(isInline("td"), false);
    });

    it("treats inline and unknown elements as inline", () => {
      assert.equal(isInline("span"), true);
      assert.equal(isInline("a"), true);
      assert.equal(isInline("button"), true);
      assert.equal(isInline("my-element"), true);
    });

    it("is case insensitive", () => {
      assert.equal(isInline("DIV"), false);
      assert.equal(isInline("SPAN"), true);
    });

    it("honours forceInline and forceBlock", () => {
      assert.equal(isInline("h1", { forceInline: ["h1"] }), true);
      assert.equal(isInline("span", { forceBlock: ["span"] }), false);
    });

    it("lets forceBlock win over forceInline, as upstream did", () => {
      assert.equal(isInline("p", { forceInline: ["p"], forceBlock: ["p"] }), false);
    });

    it("lets a `*` in forceInline outrank everything", () => {
      assert.equal(isInline("div", { forceInline: ["*"], forceBlock: ["div"] }), true);
    });
  });

  describe("isNeverClosed", () => {
    it("matches the configured list case insensitively", () => {
      assert.equal(isNeverClosed("BR", VOID_ELEMENTS), true);
      assert.equal(isNeverClosed("div", VOID_ELEMENTS), false);
    });

    it("covers every void element of the HTML standard", () => {
      for (const element of ["area", "base", "br", "col", "embed", "hr", "img"]) {
        assert.equal(isNeverClosed(element, VOID_ELEMENTS), true);
      }
    });
  });
});
