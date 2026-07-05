export interface PVHierarchy {
  pv: string;
  params: Record<string, any>;
}

export interface MPTHierarchy {
  mppt: string;
  params: Record<string, any>;
  pv: PVHierarchy[];
}

export interface InverterHierarchy {
  plant: string;
  sn: string;
  inverterParams: Record<string, any>;
  mppt: MPTHierarchy[];
}
