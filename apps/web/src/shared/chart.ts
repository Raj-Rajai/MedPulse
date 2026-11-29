/**
 * Tree-shakeable Chart.js registration for MedPulse (replaces `chart.js/auto`).
 * Only registers the 4 chart types actually used across Analytics and Admin Overview:
 * bar, line, doughnut, and pie (with category & linear scales).
 */
import {
    ArcElement,
    BarController,
    BarElement,
    CategoryScale,
    Chart,
    DoughnutController,
    Filler,
    Legend,
    LineController,
    LineElement,
    LinearScale,
    PieController,
    PointElement,
    Title,
    Tooltip,
    type ChartConfiguration,
} from 'chart.js';

Chart.register(
    ArcElement,
    BarController,
    BarElement,
    CategoryScale,
    DoughnutController,
    Filler,
    Legend,
    LineController,
    LineElement,
    LinearScale,
    PieController,
    PointElement,
    Title,
    Tooltip,
);

export { Chart, type ChartConfiguration };
export default Chart;
