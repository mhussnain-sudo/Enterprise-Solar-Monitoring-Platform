"use client";

import React, { useEffect, useState } from 'react';
import { Doughnut } from 'react-chartjs-2';
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from 'chart.js';
import axios from 'axios';
import config from '@/config';

ChartJS.register(ArcElement, Tooltip, Legend);

const DonutChart = ({ option, selectedPlant }) => {
  const [chartData, setChartData] = useState({
    labels: ['Suppressed', 'Consumed'],
    datasets: [
      {
        label: 'Suppression Data',
        data: [0, 0],
        backgroundColor: [
          'rgba(255, 99, 132, 0.2)', // Suppressed
          'rgba(75, 192, 192, 0.2)', // Consumed
        ],
        borderColor: [
          'rgba(255, 99, 132, 1)',
          'rgba(75, 192, 192, 1)',
        ],
        borderWidth: 2,
      },
    ],
  });

const apiUrl = config.API_URL;
  useEffect(() => {
    const fetchDataAndRenderChart = async () => {
      try {
        const today = new Date();
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);

        let startDate, endDate;

        if (option === 1 || option === 2) {
          endDate = yesterday.toISOString().split('T')[0];
          const startDateObj = new Date(yesterday);
          startDateObj.setDate(startDateObj.getDate() - 90);
          startDate = startDateObj.toISOString().split('T')[0];
        } else if (option === 3) {
          endDate = yesterday.toISOString().split('T')[0];
          const startDateObj = new Date(yesterday.getFullYear() - 1, 0, 1);
          startDate = startDateObj.toISOString().split('T')[0];
        }

        const suppressionResponse = await axios.post(`${apiUrl}calculate_dash_suppression`, {
          start_date: startDate,
          end_date: endDate,
          stationCode: selectedPlant,
          tarrif: 10,
          option: option,
        });

       const statResponse = await axios.post(`${config.BASE_URL}dashboard/get_dash_stat_data`, {
        option,
        plant: selectedPlant,
      });

      const responseData = typeof statResponse.data === 'string'
        ? JSON.parse(statResponse.data)
        : statResponse.data;

      // console.log("🔹 Raw statResponse:", responseData);

      const Kw = responseData.kw || 0;

      // console.log("✅ kw:", Kw);

        let suppressionValue = 0;

        if (option === 1) {
          suppressionValue = suppressionResponse.data[1]?.Suppression || 0;
        } else if (option === 2) {
          const currentMonth = yesterday.toISOString().slice(0, 7);
          suppressionValue =
            suppressionResponse.data.find(item =>
              item.Month.startsWith(currentMonth)
            )?.Suppression || 0;
        } else if (option === 3) {
          suppressionValue =
            suppressionResponse.data.find(
              item => item.Year === yesterday.getFullYear()
            )?.Suppression || 0;
        }

        const remainingValue = Kw - suppressionValue;
      



        setChartData(prev => ({
          ...prev,
          datasets: [
            {
              ...prev.datasets[0],
              data: [
                suppressionValue,
                remainingValue > 0 ? remainingValue : 0,
              ],
            },
          ],
        }));
      } catch (error) {
  console.error('Error fetching data for DonutChart:', error);

  // Reset chart to default if API fails
  setChartData(prev => ({
    ...prev,
    datasets: [
      {
        ...prev.datasets[0],
        data: [0, 0], // Suppressed, Consumed
      },
    ],
  }));
}

    };

    fetchDataAndRenderChart();
  }, [option, selectedPlant]);

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    cutout: '70%',
    plugins: {
      legend: {
        display: true,
        position: 'top',
        labels: {
          color: 'white',
        },
      },
      tooltip: {
        enabled: true,
        callbacks: {
          label: function (tooltipItem) {
            const dataset = tooltipItem.chart.data.datasets[0];
            const value = dataset.data[tooltipItem.dataIndex];
            const total = dataset.data.reduce((acc, val) => acc + val, 0);
            const percentage = ((value / total) * 100).toFixed(0);
            return `${percentage}%`;
          },
        },
        displayColors: false,
      },
    },
  };

  return (
    <div style={{ height: "20vh", width: "100%" }}>
      <Doughnut data={chartData} options={options} />
    </div>
  );
};

export default DonutChart;
