import iconUrl from "../../../../assets/chippy3/mark.png";

export function AppIcon({ className }: { readonly className?: string }) {
  return <img src={iconUrl} alt="" className={className} />;
}
