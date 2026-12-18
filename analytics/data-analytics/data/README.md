# Dataset Location & Notes

This module reads your existing real-world Nagpur groundwater telemetry CSV (`299,164` rows, `91` stations, Dec 2022 – Dec 2025) **without modifying or replacing it**.

## Default CSV Resolution Order (`src/dataLoader.js`)

1. Explicit `csvPath` argument passed to `loadGroundwaterDataset({ csvPath })`
2. `process.env.NAGPUR_CSV_PATH` environment variable
3. First `.csv` file found inside this `data/` folder (if you place a copy here; `*.csv` should stay gitignored due to 40.9 MB size)
4. `C:\Users\tejas\Downloads\5b0a8a48-83cf-4ffd-8cf2-5e299e51dc60.csv`
