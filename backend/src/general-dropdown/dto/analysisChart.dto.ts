// main.dto.ts
export class AnalysisChartDto {
  startDate: string;
  endDate: string;
  resolution: string;
  primary: PrimarySecondaryDTO[];
    secondary: PrimarySecondaryDTO[];
    kpitoggle: boolean;
    timezone: string;

    constructor(data: Partial<AnalysisChartDto> = {}) {
    this.startDate = data.startDate || '';
    this.endDate = data.endDate || '';
    this.resolution = data.resolution || '';
    this.primary = data.primary?.map(item => new PrimarySecondaryDTO(item)) || [];
    this.secondary = data.secondary?.map(item => new PrimarySecondaryDTO(item)) || [];
  }
}

// primary-secondary.dto.ts
export class PrimarySecondaryDTO {
  plants: PlantDTO[];
  kpi: string[];
  params: string[]; // New params array

  constructor(data: Partial<PrimarySecondaryDTO> = {}) {
    this.plants = data.plants?.map(plant => new PlantDTO(plant)) || [];
    this.kpi = data.kpi || [];
    this.params = data.params || [];
  }
}

// plant.dto.ts
export class PlantDTO {
  plant: string[];
  ids: string[];

  constructor(data: Partial<PlantDTO> = {}) {
    this.plant = data.plant || [];
    this.ids = data.ids || [];
  }
}