// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { makePlan, type Variant } from "../../src/domain/plan";
import { collect } from "../../src/presentation/collect";
import { fillPage } from "../../src/presentation/page";
import widgets from "../fixtures/jp-form-widgets.html?raw";

/**
 * 部品ライブラリ風のフォーム（fixtures/jp-form-widgets.html）を、content.ts と同じ手順で埋める。
 *
 * この fixture は値を script の state に持ち、DOM はそれを映すだけ。`change` を投げても
 * state は変わらない。ページ下に出る state を読んで、アプリまで届いたことを見る。
 */

const TODAY = new Date(2026, 8, 5);
const CENTER: Variant = { seed: 0, place: { kind: "center" } };
const now = async (): Promise<void> => {};

type State = {
  gender: string;
  pref: string;
  year: string;
  month: string;
  day: string;
  job: string;
  contact: string;
  agree: boolean;
  privacy: boolean;
  news: boolean;
};

/** fixture を今の document に載せ、その script を動かす。 */
function mount(): void {
  const parsed = new DOMParser().parseFromString(widgets, "text/html");
  document.body.innerHTML = parsed.body.innerHTML;
  // innerHTML で入れた script は走らないので、作り直して入れる。
  for (const old of document.querySelectorAll("script")) {
    const script = document.createElement("script");
    script.textContent = old.textContent;
    old.replaceWith(script);
  }
}

/**
 * ページが持っている値。
 *
 * @returns fixture の state
 */
const state = (): State =>
  JSON.parse((document.getElementById("state") as HTMLElement).textContent ?? "{}");

const fill = (variant: Variant = CENTER): Promise<number> =>
  fillPage(collect(document, { isVisible: () => true }), variant, TODAY, now);

const byId = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;

const input = (name: string): HTMLInputElement =>
  document.querySelector(`[name="${name}"]`) as HTMLInputElement;

/**
 * 人が押すのと同じ click。
 *
 * @param el 押す要素
 */
const click = (el: Element): void => {
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
};

beforeEach(() => {
  mount();
});

describe("acceptance / jp-form-widgets.html", () => {
  it("is a page that does not take a value from a change event alone", () => {
    // fixture の前提。ここが崩れると、下の試験は何も確かめていないことになる。
    const privacy = input("privacy");
    privacy.checked = true;
    privacy.dispatchEvent(new Event("change", { bubbles: true }));
    expect(state().privacy).toBe(false);
    expect(privacy.checked).toBe(false);
  });

  it("reaches the state of the page for every kind of control", async () => {
    await fill();
    const { person } = makePlan([], CENTER, TODAY);
    const got = state();
    expect(got.gender).toBe(person.sex === "male" ? "男性" : "女性");
    expect(got.pref).toBe("13");
    expect([got.year, got.month, got.day]).toEqual(
      [person.birth.y, person.birth.m, person.birth.d].map(String),
    );
    expect(got.job).not.toBe("");
    expect(["mail", "tel"]).toContain(got.contact);
    expect([got.agree, got.privacy]).toEqual([true, true]);
    expect(input("name").value).toBe(`${person.family}　${person.given}`);
    expect(input("city").value).toBe(person.address.city);
  });

  it("leaves the newsletter box off, as it does on a plain form", async () => {
    await fill();
    expect(state().news).toBe(false);
  });

  it("closes every list it opened", async () => {
    await fill();
    expect(document.querySelectorAll('[role="listbox"]')).toHaveLength(0);
    expect(document.querySelectorAll('[aria-expanded="true"]')).toHaveLength(0);
  });

  it("changes nothing the second time", async () => {
    const first = await fill();
    const before = JSON.stringify(state());
    expect(first).toBeGreaterThan(0);
    expect(await fill({ seed: 7, place: { kind: "center" } })).toBe(0);
    expect(JSON.stringify(state())).toBe(before);
  });

  it("keeps what a person chose first, and builds the address around the chosen prefecture", async () => {
    click(byId("pref"));
    const osaka = [...document.querySelectorAll('[role="option"]')].find(
      (o) => o.textContent === "大阪府",
    ) as Element;
    click(osaka);
    click(byId("g-o"));
    click(byId("agree"));
    expect([state().pref, state().gender, state().agree]).toEqual(["27", "その他", true]);

    await fill();
    expect([state().pref, state().gender, state().agree]).toEqual(["27", "その他", true]);
    expect(input("city").value).toMatch(/^大阪市/);
  });

  it("does not write into the inputs a component hides to carry its value", async () => {
    await fill();
    // 送信用の隠し input は、部品が state から映した値だけを持つ。
    expect(input("pref").value).toBe("13");
    expect(input("birth_year").value).toBe(state().year);
    expect((document.querySelector('select[name="job"]') as HTMLSelectElement).value).toBe(
      state().job,
    );
  });
});

describe("acceptance / a select that does not show its value while closed", () => {
  /**
   * Element Plus と同じ作り。引き金は readonly の input で、選んだ文字は別の要素に描かれる。
   * 何が選ばれているかは、開いて `aria-selected` を見るまで分からない。
   *
   * @param chosen 最初から選ばれている県
   */
  function build(chosen: string): void {
    document.body.innerHTML = `
      <label for="pref">都道府県</label>
      <div><input id="pref" readonly role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="lb"></div>
      <label for="city">市区町村</label><input id="city" name="city">`;
    const trigger = byId("pref");
    trigger.addEventListener("click", () => {
      const list = document.createElement("ul");
      list.setAttribute("role", "listbox");
      list.id = "lb";
      for (const text of ["東京都", "大阪府", "福岡県"]) {
        const li = document.createElement("li");
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", String(text === chosen));
        li.textContent = text;
        list.append(li);
      }
      document.body.append(list);
      trigger.setAttribute("aria-expanded", "true");
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        document.getElementById("lb")?.remove();
        trigger.setAttribute("aria-expanded", "false");
      }
    });
  }

  it("still builds the address around the prefecture it finds chosen on opening", async () => {
    build("大阪府");
    expect(await fill()).toBe(1);
    expect(input("city").value).toMatch(/^大阪市/);
    expect(document.getElementById("lb")).toBeNull();
  });
});
