import { Body, Controller, Post } from '@nestjs/common';
import { GeneralDropdownService } from './general-dropdown.service';
import { DropdownDto } from './dto/dropdown.dto';
import { CompareHourlyDataDto } from './dto/get-hourly-data.dto';
import { AnalysisChartDto } from './dto/analysisChart.dto';
@Controller( 'general-dropdown' )
export class GeneralDropdownController
{
    constructor (
        private readonly generalDropdownService: GeneralDropdownService,
    ) { }

    @Post( 'get_dropdown_list' )
    getDropdownList ( @Body() dto: DropdownDto )
    {
        return this.generalDropdownService.getInverterHierarchy( dto );
    }
    @Post()
    analysisChart ( @Body() dto: AnalysisChartDto )
    {
        return this.generalDropdownService.analysisChart( dto );
    }
    @Post( 'real' )
    analysisChartReal ( @Body() dto: AnalysisChartDto )
    {
        return this.generalDropdownService.analysisChartReal( dto );
    }
}