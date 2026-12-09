import {
  defaultSemanticLinkPresetByTarget,
  formatSemanticLinkDisplay,
  formatSemanticLinkLabel,
  formatSemanticLinkPerspective,
  getSemanticLinkPerspective,
  getSemanticLinkPreset,
} from "./linkSemantics";

describe("linkSemantics", () => {
  it("returns the expected default preset for each target type", () => {
    expect(defaultSemanticLinkPresetByTarget.notebook).toBe("supports");
    expect(defaultSemanticLinkPresetByTarget.lexicon).toBe("defines");
    expect(defaultSemanticLinkPresetByTarget.document).toBe("develops");
  });

  it("formats forward relationships with a right arrow", () => {
    expect(formatSemanticLinkLabel("supports")).toBe("Supports →");
    expect(formatSemanticLinkDisplay("supports", "lexicon")).toBe(
      "Supports → lexicon"
    );
  });

  it("formats backward relationships with a left arrow", () => {
    expect(formatSemanticLinkLabel("defines")).toBe("Defines ←");
    expect(formatSemanticLinkDisplay("defines", "document")).toBe(
      "document ← Defines"
    );
  });

  it("formats bidirectional relationships with a two-way arrow", () => {
    expect(formatSemanticLinkLabel("related")).toBe("Related ↔");
    expect(formatSemanticLinkDisplay("contradicts", "notebook")).toBe(
      "Contradicts ↔ notebook"
    );
  });

  it("retains the legacy titled custom relationship fallback", () => {
    const preset = getSemanticLinkPreset("builds_on");
    expect(preset.label).toBe("Builds On");
    expect(preset.symbol).toBe("↔");
    expect(formatSemanticLinkDisplay("builds_on", "document")).toBe(
      "Builds On ↔ document"
    );
  });

  it.each([
    ["supports", "Supports →", "Supported by ←"],
    ["questions", "Questions →", "Questioned by ←"],
    ["develops", "Develops →", "Developed by ←"],
    ["extends", "Extends →", "Extended by ←"],
    ["defines", "Defined by ←", "Defines →"],
    ["contradicts", "Contradicts ↔", "Contradicts ↔"],
    ["related", "Related ↔", "Related ↔"],
  ])(
    "derives both perspectives for %s without changing storage",
    (key, outgoing, incoming) => {
      expect(formatSemanticLinkPerspective(key, "outgoing")).toBe(outgoing);
      expect(formatSemanticLinkPerspective(key, "incoming")).toBe(incoming);
    }
  );

  it("does not assume that an unknown custom relationship is symmetric", () => {
    expect(formatSemanticLinkPerspective("builds_on", "outgoing")).toBe(
      "Builds On →"
    );
    expect(formatSemanticLinkPerspective("builds_on", "incoming")).toBe(
      "Incoming relationship: Builds On ←"
    );
    expect(getSemanticLinkPerspective("builds_on", "incoming")).toMatchObject({
      isCustom: true,
      direction: "backward",
      symbol: "←",
    });
  });

  it("preserves the default related relationship for older empty link types", () => {
    expect(formatSemanticLinkPerspective(null, "incoming")).toBe("Related ↔");
  });
});
