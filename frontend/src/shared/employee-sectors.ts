export const EMPLOYEE_SECTOR_LABELS: Record<string, string> = {
  logistics: 'Logística',
  assembly: 'Montagem',
  service: 'Atendimento',
  administrative: 'Administrativo',
}

export function formatEmployeeSector(value: string): string {
  return EMPLOYEE_SECTOR_LABELS[value] ?? value
}
