import {
  Braces,
  BriefcaseBusiness,
  Calculator,
  Files,
  FileText,
  Film,
  Image,
  Layers,
  Palette,
  Repeat2,
  ShieldCheck,
  Table2,
  Type,
} from "lucide-react";
const icons: Record<string, typeof Braces> = {
  developer: Braces,
  images: Image,
  pdf: FileText,
  text: Type,
  files: Files,
  data: Table2,
  media: Film,
  design: Palette,
  utilities: Calculator,
  business: BriefcaseBusiness,
  security: ShieldCheck,
  convert: Repeat2,
};
// A small piece of a category's block. The icon keeps it readable without color.
export function Chip({ category = "" }: { category?: string }) {
  const Icon = icons[category] ?? Layers;
  return (
    <span className="chip" data-tone={category}>
      <Icon />
    </span>
  );
}
