const earthRadiusMeters = 6_371_000;

function radians(value: number) {
  return (value * Math.PI) / 180;
}

export function distanceMeters(fromLatitude: number, fromLongitude: number, toLatitude: number, toLongitude: number) {
  const latitudeDelta = radians(toLatitude - fromLatitude);
  const longitudeDelta = radians(toLongitude - fromLongitude);
  const chord =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(fromLatitude)) * Math.cos(radians(toLatitude)) * Math.sin(longitudeDelta / 2) ** 2;
  return earthRadiusMeters * 2 * Math.asin(Math.min(1, Math.sqrt(chord)));
}

export function geofenceStatus(
  point: { latitude: number; longitude: number },
  establishment: { latitude: number; longitude: number; radiusMeters: number } | null,
) {
  if (!establishment) return "pendente" as const;
  const distance = distanceMeters(point.latitude, point.longitude, establishment.latitude, establishment.longitude);
  return distance <= establishment.radiusMeters ? ("aprovado" as const) : ("fora_do_raio" as const);
}
