import type { FieldInfo } from "../domain/field";
import { makePlan, type Variant } from "../domain/plan";
import type { Collected } from "./collect";
import type { Wait } from "./widget";
import { type Resolve, writePlan, writeSelects } from "./write";

/**
 * ページの空いている欄を埋める手順。spec §3 の 2〜7b。
 *
 * content.ts から呼ぶ。DOM を集めるところ（collect）と結果を返すところは content.ts に残し、
 * ここは「計画を立てて書く」だけを持つ。`chrome.*` を触らないので、テストからも同じ手順を呼べる。
 */

/**
 * 空いている欄を埋める。
 *
 * 部品の select を先に済ませる（{@link writeSelects}）。開いて読んだ選択肢は欄の情報に
 * 書き戻されるので、残りの欄の計画は、選択肢が分かった状態で立て直す。
 *
 * @param collected collect が集めた欄
 * @param variant 人物と住所の選び方
 * @param today 年齢の基準日。省略時は現在
 * @param wait 待ち方の差し替え。テストからは即座に解決するものを渡す
 * @returns 値を書いた欄の数
 */
export async function fillPage(
  collected: readonly Collected[],
  variant: Variant,
  today?: Date,
  wait?: Wait,
): Promise<number> {
  const fields = collected.map((c) => c.info);
  const first = makePlan(fields, variant, today);
  // 見えていて、まだ選ばれていない select だけを開く。触らない欄は開きもしない。
  const open = collected.flatMap((c, i) =>
    c.widget === "select" && c.info.visible && !c.info.hasValue && first.entries[i].kind !== "skip"
      ? [i]
      : [],
  );
  const picked = await writeSelects(
    collected,
    open,
    withOptions(fields, (f, i) => makePlan(f, variant, today).entries[i].value),
    false,
    wait,
  );
  return picked + (await writePlan(collected, makePlan(fields, variant, today), wait));
}

/**
 * 部品の select が開いて読んだ選択肢を `fields` に書き戻し、その欄の値を決め直す。
 *
 * 選択肢は開くまで分からないので、最初の計画では値が決まらない。分かった時点で
 * その欄の FieldInfo に足し、同じ手順で計画を立て直す。`fields` を書き換えるのは、
 * あとから立てる計画にも選択肢を見せるため。
 *
 * 選ばれている値も書き戻す。閉じているあいだは値が読めない部品があり（Ant Design、
 * Element Plus）、都道府県が選ばれていれば、その県の住所にしたいので。
 *
 * @param fields collect が集めた欄。選択肢が分かるたびに書き換わる
 * @param decide 選択肢を足した欄から、その位置の値を決める
 * @returns writeSelects に渡す決め方
 */
export function withOptions(
  fields: FieldInfo[],
  decide: (fields: readonly FieldInfo[], index: number) => string | null,
): Resolve {
  return (index, options, current) => {
    fields[index] =
      current === null
        ? { ...fields[index], options }
        : { ...fields[index], options, value: current, hasValue: true };
    return decide(fields, index);
  };
}
