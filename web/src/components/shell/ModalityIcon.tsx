import { Bike, Dumbbell, Footprints, Sailboat, Volleyball, Waves, WavesLadder } from 'lucide-react';
import type { EntryModality } from '../../../../shared/types';
const icons = {
  erg: Waves,
  row: Sailboat,
  lift: Dumbbell,
  run: Footprints,
  bike: Bike,
  swim: WavesLadder,
  other: Volleyball,
};
export function ModalityIcon({ modality }: { modality: EntryModality }) {
  const Icon = icons[modality];
  return <Icon size={20} strokeWidth={1.75} aria-hidden="true" />;
}
