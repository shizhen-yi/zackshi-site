import {acceptVisit} from "@/world/state/visit-archive";

export function POST(request: Request) {
  return acceptVisit(request, true);
}
