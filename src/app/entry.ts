export type Module = 'Service' | 'Capital' | 'LG';
export interface Payment {
  ref: string;
  date: string;
  amount: number;
}
export interface Entry {
  module: Module;
  id: string;
  name: string;
  party: string;
  branch: string;
  start: string;
  end: string;
  amount: number;
  condition: string;
  type?: string;
  glCode?: string;
  owner?: string;
  category?: string;
  parent?: string;
  closed?: string;
  issuedOn?: string;
  notes?: string;
  payments?: Payment[];
}
