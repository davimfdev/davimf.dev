/** Foto do servidor sobre a inicial do nome, que aparece se não houver foto ou ela falhar. */
export function GuildIcon({ id, name, icon }: { id: string; name: string; icon?: string | null }) {
  return <>
    {[...name][0]?.toUpperCase()}
    {icon && <img src={`https://cdn.discordapp.com/icons/${id}/${icon}.${icon.startsWith('a_') ? 'gif' : 'webp'}?size=96`} alt="" loading="lazy"
      onError={(event) => { event.currentTarget.style.display = 'none'; }} />}
  </>;
}
