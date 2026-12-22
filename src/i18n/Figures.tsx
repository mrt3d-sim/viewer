/** A message with its figures in `--font-num`; the words and units beside them keep the text face (DESIGN "Typography"). */
export function Figures({ text }: { text: string }) {
  return text.split(/(\d[\d.:/]*)/).map((part, i) => (i % 2 === 1 ? <span key={i} className="num">{part}</span> : part));
}
