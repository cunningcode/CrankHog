// A Connections card's title: the service's own icon (in its card only, as handed out: brands/BRANDS.md) and its full name.
// `asIs` for an icon with its own shape, which may only be scaled (Google's product icons): no rounded corners.
export function ServiceTitle({ icon, name, asIs = false }: { icon: string; name: string; asIs?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <img src={icon} alt="" className={asIs ? 'size-7 shrink-0' : 'size-7 shrink-0 rounded-lg'} />
      <span>{name}</span>
    </span>
  )
}
