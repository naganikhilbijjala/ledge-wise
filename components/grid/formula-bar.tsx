/**
 * Excel's formula bar: the name of the selected box, and how its number is worked out
 * ("= Opening 158.73 + Bought 411.2 ... = 119.43") - or, for a typed box, what was typed.
 */
export function FormulaBar({ name, formula, value, calculated }: { name: string; formula?: string | null; value?: string; calculated?: boolean }) {
  return (
    // on a phone: only once a box is tapped, and the explanation wraps instead of being cut off
    <div
      className={
        "no-print mb-1 min-w-0 items-stretch overflow-hidden rounded border border-gray-300 bg-white text-xs md:flex md:h-7 " +
        (name ? "flex min-h-7" : "hidden")
      }
    >
      <span className="flex w-24 shrink-0 items-center border-r border-gray-300 bg-gray-50 px-2 font-medium text-gray-700 md:w-40 md:truncate" title={name}>
        {name}
      </span>
      <span className="flex items-center px-2 font-serif italic text-gray-400">fx</span>
      <span className="flex min-w-0 items-center py-1 text-gray-800 md:truncate md:py-0" title={formula ?? value}>
        {formula ? (
          <span className="md:truncate">= {formula}</span>
        ) : calculated ? (
          <span className="text-gray-400">{value ? `${value} - worked out automatically` : "worked out automatically"}</span>
        ) : value ? (
          <span className="md:truncate">{value}</span>
        ) : (
          <span className="text-gray-400">{name ? "(empty) - typed in" : "Click a box to see how it is worked out"}</span>
        )}
      </span>
    </div>
  );
}
