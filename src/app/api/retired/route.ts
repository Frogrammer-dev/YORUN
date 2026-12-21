function retired() {
  return Response.json({ message: "종료된 게임 기능입니다." }, { status: 410 });
}
export { retired as GET, retired as POST, retired as DELETE, retired as PATCH, retired as PUT };
