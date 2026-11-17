import { StatName, UnitName } from "./enums";

export type StatUpdate = {
  name: StatName;
  value: number;
};

type BaseUpgrade = {
  id: string;
  // label?: string;
  // description?: string;
};

type StatUpgrade = { unitName: UnitName; statUpdates: StatUpdate[] };
type AddCardUpgrade = { unitName: UnitName; cost: number };

export type Upgrade = BaseUpgrade &
  (({ type: "stat" } & StatUpgrade) | ({ type: "addCard" } & AddCardUpgrade));
