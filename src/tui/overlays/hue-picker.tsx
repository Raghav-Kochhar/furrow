import { HUES, type Hue } from "../../core/schema.ts"
import { useTheme } from "../context.tsx"
import { Picker } from "../kit/picker.tsx"

/** Chooses one of the ten named colors. */
export function HuePicker({ title, current, onPick }: { title: string; current: Hue; onPick: (hue: Hue) => void }) {
  const theme = useTheme()
  return (
    <Picker
      title={title}
      width={40}
      items={HUES.map((hue) => ({
        id: hue,
        name: hue[0]!.toUpperCase() + hue.slice(1),
        icon: [{ text: "███", fg: theme.hues[hue] }],
      }))}
      checked={[current]}
      onPick={(hue) => onPick(hue as Hue)}
    />
  )
}
