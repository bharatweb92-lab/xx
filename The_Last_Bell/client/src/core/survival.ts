/** Release the switch at zero so the server starts charging the reserve. */
export function lightRequest(on:boolean, pressed:boolean, battery:number, reserve:number) {
  return (battery>0 || reserve>0) && (pressed ? !on : on);
}

export function bearing(dx:number,dz:number,yaw:number):string {
  const sector=Math.round((Math.atan2(dx,-dz)+yaw)*4/Math.PI);
  return ['↑','↗','→','↘','↓','↙','←','↖'][((sector%8)+8)%8];
}
