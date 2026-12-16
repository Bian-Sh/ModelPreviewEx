using System;
using WixToolset.Dtf.WindowsInstaller;

namespace ModelPreviewer.Installer
{
    public static class PreviewHostActions
    {
        [CustomAction]
        public static ActionResult DetectPreviewHosts(Session session)
        {
            try
            {
                session["MODELPREVIEW_CLOSE_APPROVED"] = string.Empty;
                session["PreviewHostCloseNeeded"] = new PreviewHosts().Find().Count > 0 ? "1" : string.Empty;
                return ActionResult.Success;
            }
            catch (Exception error) { return Failure(session, error); }
        }

        [CustomAction]
        public static ActionResult ClosePreviewHosts(Session session)
        {
            try
            {
                var hosts = new PreviewHosts();
                var pending = hosts.Find();
                if (pending.Count != 0)
                {
                    if (int.TryParse(session["UILevel"], out var uiLevel) && uiLevel >= 4 && session["MODELPREVIEW_CLOSE_APPROVED"] != "1")
                        throw new InvalidOperationException($"发现新启动的预览宿主 PID {pending[0].Pid}，请重新运行安装后选择关闭并继续。");
                    PreviewHosts.CloseBeforeInstall(pending, hosts.Find,
                        (target, remaining) => hosts.Stop(target, remaining, message => session.Log("ModelPreviewEx: " + message)),
                        TimeSpan.FromSeconds(6));
                }
                session.Log("ModelPreviewEx: 当前登录会话没有需要关闭的专用预览宿主，继续安装。");
                return ActionResult.Success;
            }
            catch (Exception error) { return Failure(session, error); }
        }

        private static ActionResult Failure(Session session, Exception error)
        {
            session.Log("ModelPreviewEx: 预览宿主检查失败，未开始替换文件。" + error);
            using (var message = new Record(1))
            {
                message.FormatString = "无法继续安装 ModelPreviewEx。[1]";
                message[1] = error.Message;
                session.Message(InstallMessage.Error, message);
            }
            return ActionResult.Failure;
        }
    }
}
