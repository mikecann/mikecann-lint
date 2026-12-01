import { area } from "./elide-a";
export interface Shape { r: number }
export const total = (xs: Shape[]) => xs.map(area);
