
import { PipelineStage } from 'mongoose';

export function getPowerKpiAggregationPipeline(
    startDate: string,
    endDate: string,
    resolution: '5 Mins' | 'hour' | 'day' | 'week' | 'month' | 'quarter' | 'halfyear' | 'year',
): PipelineStage[] {
    const start = startDate;
    const end = endDate;

    // Define interval sizes in seconds
    const intervalSeconds: Record<typeof resolution, number> = {
        '5 Mins': 60 * 5,
        hour: 60 * 60,
        day: 60 * 60 * 24,
        week: 60 * 60 * 24 * 7,
        month: 60 * 60 * 24 * 30, // approx. month (no calendar precision)
        quarter: 60 * 60 * 24 * 91, // approx. quarter (91 days)
        'halfyear': 60 * 60 * 24 * 182, // approx. half year (182 days)
        year: 60 * 60 * 24 * 365,
    };

    return [
        // 1️⃣ Filter by timestamp
        {
            $match: {
                $expr: {
                    $and: [
                        { $gte: [{ $toDate: '$timestamp' }, { $toDate: start }] },
                        { $lte: [{ $toDate: '$timestamp' }, { $toDate: end }] },
                    ],
                },
            },
        },

        // 2️⃣ Convert Watt/String to double
        {
            $addFields: {
                WattPerString: {
                    $divide: [{ $toDouble: '$Watt/String' }, 1000], // ← convert to kW
                },
            },
        },

        // 3️⃣ Group by SN + MPPT + String
        {
            $group: {
                _id: { sn: '$sn', MPPT: '$MPPT', String: '$Strings' },
                Watt: { $first: '$WattPerString' },
            },
        },

        // 4️⃣ Group by SN + MPPT
        {
            $group: {
                _id: { sn: '$_id.sn', MPPT: '$_id.MPPT' },
                MPPTCapacity: { $sum: '$Watt' },
                Strings: { $push: { String: '$_id.String', Watt: '$Watt' } },
            },
        },

        // 5️⃣ Group by SN
        {
            $group: {
                _id: '$_id.sn',
                SNCapacity: { $sum: '$MPPTCapacity' },
                MPPTs: {
                    $push: {
                        MPPT: '$_id.MPPT',
                        MPPTCapacity: '$MPPTCapacity',
                        Strings: '$Strings',
                    },
                },
            },
        },

        // 6️⃣ Combine all SNs → Total Plant Capacity
        {
            $group: {
                _id: null,
                PlantCapacity: { $sum: '$SNCapacity' },
                SNs: {
                    $push: { sn: '$_id', SNCapacity: '$SNCapacity', MPPTs: '$MPPTs' },
                },
            },
        },

        // 7️⃣ Generate intervals using $range (in seconds)
        {
            $addFields: {
                intervals: {
                    $map: {
                        input: {
                            $range: [
                                {
                                    $toInt: {
                                        $divide: [{ $toLong: { $toDate: startDate } }, 1000],
                                    },
                                },
                                {
                                    $toInt: {
                                        $divide: [{ $toLong: { $toDate: endDate } }, 1000],
                                    },
                                },
                                intervalSeconds[resolution],
                            ],
                        },
                        as: 't',
                        in: { $toDate: { $multiply: ['$$t', 1000] } },
                    },
                },
            },
        },

        // 8️⃣ Duplicate across intervals
        { $unwind: '$intervals' },

        // 9️⃣ Add date parts
        {
            $addFields: {
                year: { $year: '$intervals' },
                month: { $month: '$intervals' },
                week: { $isoWeek: '$intervals' },
                // Calculate quarter from month
                quarter: {
                    $switch: {
                        branches: [
                            { case: { $lte: [{ $month: '$intervals' }, 3] }, then: 1 },
                            { case: { $lte: [{ $month: '$intervals' }, 6] }, then: 2 },
                            { case: { $lte: [{ $month: '$intervals' }, 9] }, then: 3 },
                        ],
                        default: 4
                    }
                },
                // Calculate halfyear from month
                halfyear: {
                    $switch: {
                        branches: [
                            { case: { $lte: [{ $month: '$intervals' }, 6] }, then: 1 },
                        ],
                        default: 2
                    }
                }
            },
        },

        {
            $project: {
                _id: 0,
                interval: {
                    $switch: {
                        branches: [
                            {
                                case: { $in: [resolution, ['5 Mins', '5 Mins', 'hour', 'day']] },
                                then: {
                                    $dateToString: {
                                        format: {
                                            $switch: {
                                                branches: [
                                                    { case: { $eq: [resolution, '5 Mins'] }, then: '%Y-%m-%d %H:%M:%S' },
                                                    { case: { $eq: [resolution, 'hour'] }, then: '%Y-%m-%d %H:00:00' },
                                                    { case: { $eq: [resolution, 'day'] }, then: '%Y-%m-%d' },
                                                ],
                                                default: '%Y-%m-%d',
                                            },
                                        },
                                        date: '$intervals',
                                    },
                                },
                            },
                            {
                                case: { $eq: [resolution, 'week'] },
                                then: {
                                    $concat: [
                                        'W',
                                        { $toString: { $isoWeek: '$intervals' } },
                                        ' ',
                                        { $toString: { $isoWeekYear: '$intervals' } },
                                    ],
                                },
                            },
                            {
                                case: { $eq: [resolution, 'month'] },
                                then: {
                                    $concat: [
                                        {
                                            $arrayElemAt: [
                                                [
                                                    '', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                                                    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
                                                ],
                                                { $month: '$intervals' },
                                            ],
                                        },
                                        ' ',
                                        { $toString: { $year: '$intervals' } },
                                    ],
                                },
                            },
                            {
                                case: { $eq: [resolution, 'quarter'] },
                                then: {
                                    $concat: [
                                        'Q',
                                        {
                                            $toString: {
                                                $ceil: { $divide: [{ $month: '$intervals' }, 3] },
                                            },
                                        },
                                        ' ',
                                        { $toString: { $year: '$intervals' } },
                                    ],
                                },
                            },
                            {
                                case: { $eq: [resolution, 'halfyear'] },
                                then: {
                                    $concat: [
                                        'H',
                                        {
                                            $toString: {
                                                $cond: [
                                                    { $lte: [{ $month: '$intervals' }, 6] },
                                                    1,
                                                    2,
                                                ],
                                            },
                                        },
                                        ' ',
                                        { $toString: { $year: '$intervals' } },
                                    ],
                                },
                            },
                            {
                                case: { $eq: [resolution, 'year'] },
                                then: { $toString: { $year: '$intervals' } },
                            },
                        ],
                        default: { $dateToString: { format: '%Y-%m-%d', date: '$intervals' } },
                    },
                },
                PlantCapacity: 1,
                SNs: 1,
            },
        },


        // 11️⃣ Sort chronologically
        {
            $sort:
                resolution === 'month'
                    ? { year: 1, month: 1 } :
                    resolution === 'quarter'
                        ? { year: 1, quarter: 1 } :
                        resolution === 'halfyear'
                            ? { year: 1, halfyear: 1 } :
                            resolution === 'week'
                                ? { year: 1, week: 1 }
                                : resolution === 'year'
                                    ? { year: 1 }
                                    : { interval: 1 },
        },
    ];
}
export function getIrradianceKpiAggregationPipeline(
    startDate: string,
    endDate: string,
    resolution: '5 Mins' | 'hour' | 'day' | 'week' | 'month' | 'quarter' | 'halfyear' | 'year',
): PipelineStage[] {
    const res = resolution.toLowerCase();

    const dateTrunc: Record<string, any> = {
        '5 mins': { $dateTrunc: { date: { $toDate: '$timestamp' }, unit: 'hour' } },
        hour: { $dateTrunc: { date: { $toDate: '$timestamp' }, unit: 'hour' } },
        day: { $dateTrunc: { date: { $toDate: '$timestamp' }, unit: 'day' } },
        week: { $dateTrunc: { date: { $toDate: '$timestamp' }, unit: 'week' } },
        month: { $dateTrunc: { date: { $toDate: '$timestamp' }, unit: 'month' } },
        quarter: { $dateTrunc: { date: { $toDate: '$timestamp' }, unit: 'month' } },
        halfyear: { $dateTrunc: { date: { $toDate: '$timestamp' }, unit: 'month' } },
        year: { $dateTrunc: { date: { $toDate: '$timestamp' }, unit: 'year' } },
    };

    const start = startDate;
    const end = endDate;

    const pipeline: PipelineStage[] = [
        // 1️⃣ Filter documents
        {
            $match: {
                $expr: {
                    $and: [
                        { $gte: [{ $toDate: '$timestamp' }, { $toDate: start }] },
                        { $lte: [{ $toDate: '$timestamp' }, { $toDate: end }] },
                        { $gt: ['$dataItemMap.radiation_intensity', 0] },
                    ],
                },
            },
        },

        // 2️⃣ Add time fields depending on resolution
        {
            $addFields: {
                truncatedDate: dateTrunc[res],
                monthNumber: { $month: { $toDate: '$timestamp' } },
                yearNumber: { $year: { $toDate: '$timestamp' } },
                ...(res === 'week'
                    ? {
                        weekNumber: { $isoWeek: { $toDate: '$timestamp' } },
                        weekYear: { $isoWeekYear: { $toDate: '$timestamp' } },
                    }
                    : res === 'month'
                        ? {
                            monthNumber: { $month: { $toDate: '$timestamp' } },
                            monthYear: { $year: { $toDate: '$timestamp' } },
                        }
                        : res === 'quarter'
                            ? {
                                quarterNumber: {
                                    $switch: {
                                        branches: [
                                            { case: { $lte: [{ $month: { $toDate: '$timestamp' } }, 3] }, then: 1 },
                                            { case: { $lte: [{ $month: { $toDate: '$timestamp' } }, 6] }, then: 2 },
                                            { case: { $lte: [{ $month: { $toDate: '$timestamp' } }, 9] }, then: 3 },
                                        ],
                                        default: 4
                                    }
                                },
                                quarterYear: { $year: { $toDate: '$timestamp' } },
                            }
                            : res === 'halfyear'
                                ? {
                                    halfyearNumber: {
                                        $switch: {
                                            branches: [
                                                { case: { $lte: [{ $month: { $toDate: '$timestamp' } }, 6] }, then: 1 },
                                            ],
                                            default: 2
                                        }
                                    },
                                    halfyearYear: { $year: { $toDate: '$timestamp' } },
                                }
                                : res === 'year'
                                    ? {
                                        yearNumber: { $year: { $toDate: '$timestamp' } },
                                    }
                                    : {}),
            },
        },

        // 3️⃣ Group by Plant + time bucket
        {
            $group: {
                _id:
                    res === 'week'
                        ? { Plant: '$Plant', week: '$weekNumber', year: '$weekYear' }
                        : res === 'month'
                            ? { Plant: '$Plant', month: '$monthNumber', year: '$monthYear' }
                            : res === 'quarter'
                                ? { Plant: '$Plant', quarter: '$quarterNumber', year: '$quarterYear' }
                                : res === 'halfyear'
                                    ? { Plant: '$Plant', halfyear: '$halfyearNumber', year: '$halfyearYear' }
                                    : res === 'year'
                                        ? { Plant: '$Plant', year: '$yearNumber' }
                                        : { Plant: '$Plant', date: '$truncatedDate' },

                totalRadiation: { $sum: '$dataItemMap.radiation_intensity' },
                avgRadiation: { $avg: '$dataItemMap.radiation_intensity' },
                count: { $sum: 1 },
                // Store original date for formatting and sorting
                originalDate: { $first: { $toDate: '$timestamp' } }
            },
        },

        // 4️⃣ Format the date labels and add sort fields
        {
            $addFields: {
                formattedDate:
                    res === '5 mins'
                        ? { $dateToString: { format: "%Y-%m-%d %H:00:00", date: "$_id.date" } }
                        : res === 'hour'
                            ? { $dateToString: { format: "%Y-%m-%d %H:00:00", date: "$_id.date" } }
                            : res === 'day'
                                ? { $dateToString: { format: "%Y-%m-%d", date: "$_id.date" } }
                                : res === 'week'
                                    ? {
                                        $concat: [
                                            "W",
                                            { $toString: "$_id.week" },
                                            " ",
                                            { $toString: "$_id.year" }
                                        ]
                                    }
                                    : res === 'month'
                                        ? {
                                            $let: {
                                                vars: {
                                                    monthNames: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
                                                },
                                                in: {
                                                    $concat: [
                                                        { $arrayElemAt: ["$$monthNames", { $subtract: ["$_id.month", 1] }] },
                                                        " ",
                                                        { $toString: "$_id.year" }
                                                    ]
                                                }
                                            }
                                        }
                                        : res === 'quarter'
                                            ? {
                                                $concat: [
                                                    "Q",
                                                    { $toString: "$_id.quarter" },
                                                    " ",
                                                    { $toString: "$_id.year" }
                                                ]
                                            }
                                            : res === 'halfyear'
                                                ? {
                                                    $concat: [
                                                        "H",
                                                        { $toString: "$_id.halfyear" },
                                                        " ",
                                                        { $toString: "$_id.year" }
                                                    ]
                                                }
                                                : res === 'year'
                                                    ? { $toString: "$_id.year" }
                                                    : "",
                // Add sort field for proper ordering
                sortField: '$originalDate'
            }
        },

        // 5️⃣ Group by Plant — collect all buckets
        {
            $group: {
                _id: '$_id.Plant',
                allDates: {
                    $push: {
                        interval: '$formattedDate',
                        totalRadiation: { $round: ['$totalRadiation', 2] },
                        avgRadiation: { $round: ['$avgRadiation', 2] },
                        count: '$count',
                        sortField: '$sortField'
                    },
                },
                grandTotalRadiation: { $sum: '$totalRadiation' },
                grandAvgRadiation: { $avg: '$avgRadiation' },
                grandCount: { $sum: '$count' },
            },
        },

        // 6️⃣ Sort the existing data
        {
            $project: {
                Plant: '$_id',
                allDates: {
                    $sortArray: {
                        input: '$allDates',
                        sortBy: { sortField: 1 }
                    },
                },
                grandTotalRadiation: { $round: ['$grandTotalRadiation', 2] },
                grandAvgRadiation: { $round: ['$grandAvgRadiation', 2] },
                grandCount: 1,
                _id: 0,
            },
        },
    ];

    // 7️⃣ Expand hourly → 5-min buckets for 5 Mins resolution ONLY
    if (res.includes('5') && res.includes('min')) {
        console.log('✅ 5-minute expansion code EXECUTING');
        pipeline.push(
            { $unwind: '$allDates' },
            {
                $addFields: {
                    fiveMinIntervals: {
                        $map: {
                            input: { $range: [0, 12] },
                            as: 'minuteIndex',
                            in: {
                                interval: {
                                    $dateToString: {
                                        format: "%Y-%m-%d %H:%M:00",
                                        date: {
                                            $add: [
                                                '$allDates.sortField',
                                                { $multiply: ['$$minuteIndex', 1000 * 60 * 5] }
                                            ]
                                        }
                                    }
                                },
                                totalRadiation: '$allDates.totalRadiation',
                                avgRadiation: '$allDates.avgRadiation',
                                count: '$allDates.count',
                                sortField: {
                                    $add: [
                                        '$allDates.sortField',
                                        { $multiply: ['$$minuteIndex', 1000 * 60 * 5] }
                                    ]
                                }
                            },
                        },
                    },
                },
            },
            { $unwind: '$fiveMinIntervals' },
            {
                $group: {
                    _id: '$Plant',
                    allDates: { $push: '$fiveMinIntervals' },
                    grandTotalRadiation: { $first: '$grandTotalRadiation' },
                    grandAvgRadiation: { $first: '$grandAvgRadiation' },
                    grandCount: { $first: '$grandCount' },
                },
            },
            {
                $project: {
                    Plant: '$_id',
                    allDates: {
                        $sortArray: {
                            input: '$allDates',
                            sortBy: { sortField: 1 }
                        },
                    },
                    grandTotalRadiation: 1,
                    grandAvgRadiation: 1,
                    grandCount: 1,
                    _id: 0,
                },
            }
        );
    }

    // 8️⃣ Remove sort fields from final output
    pipeline.push({
        $project: {
            Plant: 1,
            allDates: {
                $map: {
                    input: '$allDates',
                    as: 'dateItem',
                    in: {
                        interval: '$$dateItem.interval',
                        totalRadiation: '$$dateItem.totalRadiation',
                        avgRadiation: '$$dateItem.avgRadiation',
                        count: '$$dateItem.count',
                    },
                },
            },
            grandTotalRadiation: 1,
            grandAvgRadiation: 1,
            grandCount: 1,
        },
    });

    return pipeline;
}
