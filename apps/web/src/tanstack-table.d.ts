import type { RowData } from '@tanstack/react-table';

declare module '@tanstack/react-table' {
  // Sarakkeen lisätieto: oikealle = oikealle tasattu (luvut). Tyhjä TValue varjostetaan.
  interface ColumnMeta<TData extends RowData, TValue> {
    oikealle?: boolean;
    /** false = sarake piilotetaan puhelimella. */
    puhelimella?: boolean;
    /** Solun ja otsikon paikka puhelimen pinotussa rivissä (`puhelin:`-luokat). */
    puhelinLuokka?: string;
  }
}
