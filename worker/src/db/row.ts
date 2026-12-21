export type Row<T> = {
  [K in keyof T]: K extends 'zone_meters' ? string | null : T[K] extends boolean ? number : T[K];
};
