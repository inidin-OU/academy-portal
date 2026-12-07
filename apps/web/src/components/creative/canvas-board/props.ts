/** What the canvas board is given. */
export interface BoardProps {
  token: string;
  spaceId: string;
  artifactId: string;
  targets?: { id: string; label: string }[];
  own?: boolean;
}
