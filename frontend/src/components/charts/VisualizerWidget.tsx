import React, { useState, useEffect, useRef } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";

export interface VisualizerWidgetProps {
  chart: any;
  data: any;
  primaryColorHsl: string;
}

export const VisualizerWidget: React.FC<VisualizerWidgetProps> = ({ chart, data, primaryColorHsl }) => {
  const [activeTab, setActiveTab] = useState<"chart" | "table">("chart");
  const [chartType, setChartType] = useState<"bar" | "line" | "area">("bar");
  const chartRef = useRef<HTMLDivElement>(null);

  const getTableData = () => {
    if (data?.result?.data) {
      const rows = data.result.data;
      const headers = data?.result?.schema?.fields
        ? data.result.schema.fields.map((f: any) => f.name)
        : (Array.isArray(rows) && rows.length > 0 ? Object.keys(rows[0]) : []);
      return { headers, rows };
    }

    const vegaConfig = chart?.result?.vegaConfig;
    if (vegaConfig) {
      let values = vegaConfig.data?.values;
      if (!values && vegaConfig.data?.name && vegaConfig.datasets) {
        values = vegaConfig.datasets[vegaConfig.data.name];
      }
      if (Array.isArray(values) && values.length > 0) {
        return {
          headers: Object.keys(values[0]),
          rows: values,
        };
      }
    }
    return null;
  };

  const tableData = getTableData();

  const getChartFields = () => {
    if (!tableData || !tableData.rows || tableData.rows.length === 0) return null;
    const firstRow = tableData.rows[0];
    const keys = Object.keys(firstRow);
    if (tableData.rows.length > 250 || keys.length > 15) return null;

    const isNum = (val: any) => typeof val === "number" || (typeof val === "string" && !isNaN(Number(val)) && val.trim() !== "");
    const nominalFields = keys.filter(k => !isNum(firstRow[k]));
    const quantitativeFields = keys.filter(k => isNum(firstRow[k]));

    let nominalField = "";
    for (const nf of nominalFields) {
      const uniqueVals = new Set(tableData.rows.map((r: any) => String(r[nf] || ""))).size;
      if (uniqueVals > 1) {
        nominalField = nf;
        break;
      }
    }
    if (!nominalField) nominalField = nominalFields[0] || (keys.length >= 2 ? keys[0] : "");

    const isIdentifierCol = (col: string) => {
      const c = col.toLowerCase();
      return c.includes("name") || c.includes("phone") || c.includes("email") || c.includes("id") || c.includes("vin") || c.includes("address") || c.includes("uuid") || c.includes("customer");
    };
    if (tableData.rows.length > 10 && isIdentifierCol(nominalField)) {
      return null;
    }

    let seriesField = "";
    for (const nf of nominalFields) {
      if (nf !== nominalField && !isIdentifierCol(nf)) {
        const uniqueVals = new Set(tableData.rows.map((r: any) => String(r[nf] || ""))).size;
        if (uniqueVals > 1 && uniqueVals <= 7) {
          seriesField = nf;
          break;
        }
      }
    }

    const isBadMetricCol = (col: string) => {
      const c = col.toLowerCase();
      return c.includes("year") || c.includes("id") || c.includes("vin") || c.includes("phone") || c.includes("zip") || c.includes("date") || c.includes("number");
    };
    const validQuantFields = quantitativeFields.filter(k => !isBadMetricCol(k));
    const quantitativeField = validQuantFields[0] || quantitativeFields[0] || (keys.length >= 2 ? keys[1] : "");

    if (nominalField && quantitativeField) {
      const avgLen = tableData.rows.reduce((acc: number, r: any) => acc + String(r[nominalField] || "").length, 0) / tableData.rows.length;
      if (avgLen > 35) return null;

      let rowsForChart: any[] = [];
      let seriesNames: string[] = [];

      if (seriesField) {
        const pivotedMap = new Map<string, any>();
        const sNamesSet = new Set<string>();
        for (const r of tableData.rows.slice(0, 150)) {
          const xVal = String(r[nominalField] || "");
          const sVal = String(r[seriesField] || "Value");
          sNamesSet.add(sVal);
          if (!pivotedMap.has(xVal)) {
            pivotedMap.set(xVal, { [nominalField]: xVal });
          }
          pivotedMap.get(xVal)[sVal] = Number(r[quantitativeField]) || 0;
        }
        rowsForChart = Array.from(pivotedMap.values());
        seriesNames = Array.from(sNamesSet);
      } else {
        rowsForChart = tableData.rows.slice(0, 50).map((r: any) => {
          const rowObj: any = { ...r };
          for (const qf of quantitativeFields) {
            rowObj[qf] = Number(r[qf]) || 0;
          }
          return rowObj;
        });
        seriesNames = [quantitativeField];
      }

      if (!seriesField) {
        const uniqueX = new Set(rowsForChart.map((r: any) => String(r[nominalField] || ""))).size;
        if (uniqueX < rowsForChart.length || rowsForChart.length > 15) {
          return null;
        }
      }

      return { nominalField, quantitativeField, seriesField, seriesNames, rows: rowsForChart };
    }
    return null;
  };

  const chartFields = getChartFields();

  const isIdentifierReport = () => {
    if (!tableData || !tableData.rows || tableData.rows.length <= 10) return false;
    const firstRow = tableData.rows[0];
    const keys = Object.keys(firstRow);
    return keys.some(k => {
      const c = k.toLowerCase();
      return c.includes("name") || c.includes("phone") || c.includes("email") || c.includes("id") || c.includes("vin") || c.includes("address") || c.includes("uuid") || c.includes("customer");
    });
  };

  const getEffectiveVegaConfig = () => {
    if (isIdentifierReport()) return null;
    if (chart?.result?.vegaConfig) return chart.result.vegaConfig;
    if (chartFields) return null;
    return null;
  };

  const effectiveVegaConfig = getEffectiveVegaConfig();
  const hasChart = !!chartFields || !!effectiveVegaConfig;
  const hasData = !!tableData;

  useEffect(() => {
    if (!hasChart && hasData) {
      setActiveTab("table");
    } else if (hasChart) {
      setActiveTab("chart");
    }
  }, [hasChart, hasData]);

  useEffect(() => {
    if (activeTab !== "chart" || !chartRef.current || !effectiveVegaConfig) return;

    const element = chartRef.current;

    const getHexColorFromHsl = (hslString: string) => {
      if (!hslString) return "#4285F4";
      const parts = hslString.split(" ");
      if (parts.length < 3) return "#4285F4";

      const h = parseInt(parts[0]);
      const s = parseInt(parts[1].replace("%", "")) / 100;
      const l = parseInt(parts[2].replace("%", "")) / 100;

      const a = s * Math.min(l, 1 - l);
      const f = (n: number) => {
        const k = (n + h / 30) % 12;
        const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
        return Math.round(255 * color).toString(16).padStart(2, "0");
      };
      return `#${f(0)}${f(8)}${f(4)}`;
    };

    const runEmbed = async () => {
      try {
        // Dynamically import vega-embed only when a Vega-Lite spec is actually rendered
        const { default: vegaEmbed } = await import("vega-embed");
        const vegaSpec = JSON.parse(JSON.stringify(effectiveVegaConfig));
        const hexColor = getHexColorFromHsl(primaryColorHsl);

        vegaSpec.width = "container";
        vegaSpec.autosize = { type: "fit-x", contains: "padding" };

        if (vegaSpec.config && vegaSpec.config.range) {
          vegaSpec.config.range.category = [hexColor, "#10b981", "#f59e0b", "#ef4444", "#8b5cf6"];
        }

        await vegaEmbed(element, vegaSpec, {
          actions: false,
          theme: "dark",
        });
      } catch (err) {
        console.error("Vega rendering error:", err);
      }
    };

    runEmbed();
  }, [activeTab, effectiveVegaConfig, primaryColorHsl]);

  if (!hasChart && !hasData) return null;

  return (
    <div className="w-full flex flex-col mt-4 bg-slate-900/40 border border-white/6 rounded-2xl overflow-hidden shadow-lg">
      <div className="px-5 py-3 bg-white/2 border-b border-white/6 flex justify-between items-center">
        <span className="text-xs font-semibold text-slate-400">
          {hasChart ? (chartFields ? `${chartFields.quantitativeField} by ${chartFields.nominalField}` : chart?.result?.vegaConfig?.title || effectiveVegaConfig?.title || "Data Insights") : "Data Grid"}
        </span>
        <div className="flex items-center gap-2">
          {tableData && tableData.rows && tableData.rows.length > 0 && (
            <button
              onClick={() => {
                const csvContent = "data:text/csv;charset=utf-8," +
                  [tableData.headers.join(","), ...tableData.rows.map((row: any) => tableData.headers.map((h: string) => `"${String(row[h] !== undefined ? row[h] : "").replace(/"/g, '""')}"`).join(","))].join("\n");
                const encodedUri = encodeURI(csvContent);
                const link = document.createElement("a");
                link.setAttribute("href", encodedUri);
                link.setAttribute("download", "bigquery_export.csv");
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
              }}
              className="px-2.5 py-1 text-[11px] font-medium rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/6 transition flex items-center gap-1.5 cursor-pointer shadow-sm"
              title="Download results as CSV"
            >
              📥 CSV
            </button>
          )}
          {chartFields && activeTab === "chart" && (
            <div className="flex gap-1 p-0.5 bg-slate-950/60 rounded-lg border border-white/6 mr-1">
              <button
                onClick={() => setChartType("bar")}
                className={`px-2 py-0.5 text-[10px] font-medium rounded transition ${chartType === "bar" ? "bg-brand-primary text-white shadow-sm" : "text-slate-400 hover:text-white"}`}
                title="Bar Chart"
              >
                📊 Bar
              </button>
              <button
                onClick={() => setChartType("line")}
                className={`px-2 py-0.5 text-[10px] font-medium rounded transition ${chartType === "line" ? "bg-brand-primary text-white shadow-sm" : "text-slate-400 hover:text-white"}`}
                title="Line Chart"
              >
                📈 Line
              </button>
              <button
                onClick={() => setChartType("area")}
                className={`px-2 py-0.5 text-[10px] font-medium rounded transition ${chartType === "area" ? "bg-brand-primary text-white shadow-sm" : "text-slate-400 hover:text-white"}`}
                title="Area Chart"
              >
                📉 Area
              </button>
            </div>
          )}
          {hasChart && hasData && (
            <div className="flex gap-1.5 p-0.5 bg-slate-950/60 rounded-lg border border-white/6">
              <button
                onClick={() => setActiveTab("chart")}
                className={`px-3 py-1 text-xs font-medium rounded-md transition select-none cursor-pointer ${
                  activeTab === "chart"
                    ? "bg-brand-primary text-white shadow-sm"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Chart
              </button>
              <button
                onClick={() => setActiveTab("table")}
                className={`px-3 py-1 text-xs font-medium rounded-md transition select-none cursor-pointer ${
                  activeTab === "table"
                    ? "bg-brand-primary text-white shadow-sm"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Table
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="p-5">
        {activeTab === "chart" && hasChart && (
          chartFields ? (
            <div className="w-full h-80 pt-4 pb-2 px-2 bg-transparent animate-scaleIn">
              <ResponsiveContainer width="100%" height="100%">
                {chartType === "bar" ? (
                  <BarChart data={chartFields.rows} margin={{ top: 10, right: 30, left: 15, bottom: 55 }}>
                    <defs>
                      <linearGradient id="barGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#8b5cf6" stopOpacity={0.95}/>
                        <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.5}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.3} vertical={false} />
                    <XAxis
                      dataKey={chartFields.nominalField}
                      stroke="#94a3b8"
                      fontSize={11}
                      tickLine={false}
                      axisLine={{ stroke: '#475569' }}
                      angle={-20}
                      textAnchor="end"
                      interval={0}
                      tickFormatter={(val: any) => typeof val === 'string' && val.length > 18 ? val.substring(0, 16) + '...' : val}
                    />
                    <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'rgba(15, 23, 42, 0.95)', borderColor: 'rgba(255, 255, 255, 0.1)', borderRadius: '12px', fontSize: '12px', color: '#f8fafc', backdropFilter: 'blur(8px)', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.5)' }}
                      itemStyle={{ color: '#60a5fa', fontWeight: 600 }}
                      cursor={{ fill: 'rgba(255, 255, 255, 0.04)' }}
                    />
                    {chartFields.seriesNames.length > 1 ? (
                      <>
                        <Legend wrapperStyle={{ fontSize: '11px', paddingBottom: '8px' }} />
                        {chartFields.seriesNames.map((sName: string, idx: number) => (
                          <Bar key={sName} dataKey={sName} fill={["#8b5cf6", "#3b82f6", "#10b981", "#f59e0b", "#ec4899", "#06b6d4", "#a855f7"][idx % 7]} radius={[4, 4, 0, 0]} animationDuration={800} />
                        ))}
                      </>
                    ) : (
                      <Bar dataKey={chartFields.quantitativeField} fill="url(#barGradient)" radius={[6, 6, 0, 0]} animationDuration={800} />
                    )}
                  </BarChart>
                ) : chartType === "line" ? (
                  <LineChart data={chartFields.rows} margin={{ top: 10, right: 30, left: 15, bottom: 55 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.3} vertical={false} />
                    <XAxis
                      dataKey={chartFields.nominalField}
                      stroke="#94a3b8"
                      fontSize={11}
                      tickLine={false}
                      axisLine={{ stroke: '#475569' }}
                      angle={-20}
                      textAnchor="end"
                      interval={0}
                      tickFormatter={(val: any) => typeof val === 'string' && val.length > 18 ? val.substring(0, 16) + '...' : val}
                    />
                    <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'rgba(15, 23, 42, 0.95)', borderColor: 'rgba(255, 255, 255, 0.1)', borderRadius: '12px', fontSize: '12px', color: '#f8fafc', backdropFilter: 'blur(8px)' }}
                      itemStyle={{ color: '#60a5fa', fontWeight: 600 }}
                    />
                    {chartFields.seriesNames.length > 1 ? (
                      <>
                        <Legend wrapperStyle={{ fontSize: '11px', paddingBottom: '8px' }} />
                        {chartFields.seriesNames.map((sName: string, idx: number) => (
                          <Line key={sName} type="monotone" dataKey={sName} stroke={["#8b5cf6", "#3b82f6", "#10b981", "#f59e0b", "#ec4899", "#06b6d4", "#a855f7"][idx % 7]} strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 7 }} animationDuration={800} />
                        ))}
                      </>
                    ) : (
                      <Line type="monotone" dataKey={chartFields.quantitativeField} stroke="#60a5fa" strokeWidth={3} dot={{ fill: '#8b5cf6', strokeWidth: 2, r: 5 }} activeDot={{ r: 8, fill: '#3b82f6' }} animationDuration={800} />
                    )}
                  </LineChart>
                ) : (
                  <AreaChart data={chartFields.rows} margin={{ top: 10, right: 30, left: 15, bottom: 55 }}>
                    <defs>
                      <linearGradient id="areaGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#60a5fa" stopOpacity={0.7}/>
                        <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.05}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.3} vertical={false} />
                    <XAxis
                      dataKey={chartFields.nominalField}
                      stroke="#94a3b8"
                      fontSize={11}
                      tickLine={false}
                      axisLine={{ stroke: '#475569' }}
                      angle={-20}
                      textAnchor="end"
                      interval={0}
                      tickFormatter={(val: any) => typeof val === 'string' && val.length > 18 ? val.substring(0, 16) + '...' : val}
                    />
                    <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'rgba(15, 23, 42, 0.95)', borderColor: 'rgba(255, 255, 255, 0.1)', borderRadius: '12px', fontSize: '12px', color: '#f8fafc', backdropFilter: 'blur(8px)' }}
                      itemStyle={{ color: '#60a5fa', fontWeight: 600 }}
                    />
                    {chartFields.seriesNames.length > 1 ? (
                      <>
                        <Legend wrapperStyle={{ fontSize: '11px', paddingBottom: '8px' }} />
                        {chartFields.seriesNames.map((sName: string, idx: number) => (
                          <Area key={sName} type="monotone" dataKey={sName} stroke={["#8b5cf6", "#3b82f6", "#10b981", "#f59e0b", "#ec4899", "#06b6d4", "#a855f7"][idx % 7]} fill={["#8b5cf6", "#3b82f6", "#10b981", "#f59e0b", "#ec4899", "#06b6d4", "#a855f7"][idx % 7]} fillOpacity={0.3} strokeWidth={2} animationDuration={800} />
                        ))}
                      </>
                    ) : (
                      <Area type="monotone" dataKey={chartFields.quantitativeField} stroke="#3b82f6" strokeWidth={2.5} fill="url(#areaGradient)" animationDuration={800} />
                    )}
                  </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
          ) : (
            <div ref={chartRef} className="w-full overflow-x-auto bg-transparent animate-scaleIn"></div>
          )
        )}

        {activeTab === "table" && tableData && (
          <div className="overflow-x-auto max-h-64 rounded-xl border border-white/6 bg-slate-950/30">
            <table className="w-full border-collapse text-xs text-left">
              <thead>
                <tr className="bg-white/3 border-b border-white/6 text-slate-400 font-semibold">
                  {tableData.headers.map((h: string, idx: number) => (
                    <th key={idx} className="px-4 py-2.5 whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tableData.rows.map((row: any, rIdx: number) => (
                  <tr
                    key={rIdx}
                    className="hover:bg-white/2 border-b border-white/3 text-slate-300 animate-row-slide"
                    style={{ animationDelay: `${Math.min(rIdx * 0.04, 0.8)}s` }}
                  >
                    {tableData.headers.map((h: string, fIdx: number) => (
                      <td key={fIdx} className="px-4 py-2.5 whitespace-nowrap">
                        {row[h] !== undefined ? String(row[h]) : "-"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default VisualizerWidget;
