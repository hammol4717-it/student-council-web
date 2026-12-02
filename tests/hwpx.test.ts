import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import JSZip from "jszip";
import { GOLDEN } from "./golden";
import { loadExample } from "./load";
import { classify } from "../src/engine/classify";
import { settleAll } from "../src/engine/settle";
import { addRemarks, applyCodeNotes } from "../src/engine/remarks";
import { headerXmlFixed, hwpxBytes, sectionXml } from "../src/engine/hwpx";

const ex = loadExample();
const s = applyCodeNotes(addRemarks(settleAll(classify(ex.bank.tx, ex.asg, ex.cfg).cls, ex.cfg), ex.cfg), ex.asg);
const goldenZip = (f: string) => JSZip.loadAsync(readFileSync(join(GOLDEN, "hwpx", `${f}.hwpx`)));

describe("한글 결산안 (R write_settlement_hwpx)", () => {
  for (const r of Object.values(s.units)) {
    it(`${r.unit.결산단위}: 본문 XML 이 R 이 만든 것과 한 글자도 다르지 않다`, async () => {
      const z = await goldenZip(r.unit.출력파일);
      const want = await z.file("Contents/section0.xml")!.async("string");
      expect(sectionXml(r, ex.cfg, ex.bank.meta[r.unit.통장])).toBe(want);
    });
  }
  it("양식 머리(header.xml)도 같고, 만든 파일을 다시 열 수 있다", async () => {
    const r = s.units["단합대회"];
    const z0 = await goldenZip(r.unit.출력파일);
    expect(headerXmlFixed()).toBe(await z0.file("Contents/header.xml")!.async("string"));
    const z = await JSZip.loadAsync(await hwpxBytes(r, ex.cfg, ex.bank.meta[r.unit.통장]));
    expect(Object.keys(z.files)[0]).toBe("mimetype");
    expect(await z.file("mimetype")!.async("string")).toBe("application/hwp+zip");
    expect(await z.file("Contents/section0.xml")!.async("string")).toBe(await z0.file("Contents/section0.xml")!.async("string"));
  });
});
