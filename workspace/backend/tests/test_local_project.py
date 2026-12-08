"""A local project keeps the folder its sessions run in."""

from fastapi.testclient import TestClient

from app.main import app
from tests.test_visibility import people  # noqa: F401


def test_project_directory_round_trip():
    client = TestClient(app, client=("127.0.0.1", 50000))
    created = client.post("/v1/local/projects", json={"name": "Stands", "directory": "/tmp/stands"}).json()["data"]
    assert created["directory"] == "/tmp/stands"
    listed = client.get("/v1/local/projects").json()["data"]
    row = next(item for item in listed if item["slug"] == created["slug"])
    assert row["directory"] == "/tmp/stands"
    updated = client.patch(f"/v1/local/projects/{created['slug']}", json={"directory": "/tmp/blog"}).json()["data"]
    assert updated["directory"] == "/tmp/blog"


def test_workspace_token_can_mention_thread_agents(client, workspace, people, db):
    from tests.test_thread_agent_settings import setup_thread
    setup_thread(client, workspace, db)
    data = client.get(
        f"/v1/channels/settings-test/participants?network={workspace['id']}",
        headers={"X-Workspace-Token": workspace["token"]},
    )
    assert data.status_code == 200, data.text
    agents = data.json()["data"]["agents"]
    assert agents, data.text
    assert all(agent["request_access"] == "yes" for agent in agents)


def test_local_projects_refuse_a_remote_caller():
    client = TestClient(app)
    assert client.get("/v1/local/projects").status_code == 403


def test_convert_quick_chat_preserves_channel_messages_and_identity():
    client = TestClient(app, client=("127.0.0.1", 50000))
    project = client.post("/v1/local/projects", json={"name": "自由对话"}).json()["data"]
    headers = {"X-Workspace-Token": project["token"]}
    created = client.post("/v1/events", headers=headers, json={
        "network": project["slug"], "type": "network.channel.create",
        "source": "human:user", "target": "core", "payload": {"title": "保留的会话"},
    })
    assert created.status_code == 200, created.text
    channel = created.json()["data"]["metadata"]["channel_name"]
    sent = client.post("/v1/events", headers=headers, json={
        "network": project["slug"], "type": "workspace.message.posted",
        "source": "human:user", "target": f"channel/{channel}",
        "payload": {"content": "转换后仍在原会话"},
    })
    assert sent.status_code == 200, sent.text
    message_id = sent.json()["data"]["id"]
    converted = client.patch(f"/v1/local/projects/{project['slug']}", json={
        "directory": "/tmp/project-conversion", "name": "已绑定项目",
    }).json()["data"]
    assert converted["slug"] == project["slug"]
    assert converted["token"] == project["token"]
    assert converted["name"] == "已绑定项目"
    events = client.get("/v1/events", headers=headers, params={"network": project["slug"], "channel": channel}).json()["data"]["events"]
    assert any(e["id"] == message_id and e["payload"]["content"] == "转换后仍在原会话" for e in events)


def test_binding_rejects_relative_directories_and_blank_names():
    client = TestClient(app, client=("127.0.0.1", 50000))
    project = client.post("/v1/local/projects", json={"name": "自由对话"}).json()["data"]
    assert client.patch(f"/v1/local/projects/{project['slug']}", json={"directory": "../elsewhere"}).status_code == 400
    assert client.patch(f"/v1/local/projects/{project['slug']}", json={"directory": "/tmp/project", "name": " "}).status_code == 400


def test_delete_project_hides_it_and_keeps_the_folder(tmp_path):
    folder = tmp_path / "notes"
    folder.mkdir()
    (folder / "keep.txt").write_text("stay")
    client = TestClient(app, client=("127.0.0.1", 50000))
    created = client.post("/v1/local/projects", json={"name": "Notes", "directory": str(folder)}).json()["data"]
    removed = client.delete(f"/v1/local/projects/{created['slug']}")
    assert removed.status_code == 200, removed.text
    listed = client.get("/v1/local/projects").json()["data"]
    assert all(item["slug"] != created["slug"] for item in listed)
    assert (folder / "keep.txt").read_text() == "stay"


def test_deleted_channel_leaves_discovery():
    client = TestClient(app, client=("127.0.0.1", 50000))
    project = client.post("/v1/local/projects", json={"name": "Threads"}).json()["data"]
    headers = {"X-Workspace-Token": project["token"]}
    created = client.post("/v1/events", headers=headers, json={
        "network": project["slug"], "type": "network.channel.create",
        "source": "human:user", "target": "core", "payload": {"title": "要删的会话"},
    })
    assert created.status_code == 200, created.text
    channel = created.json()["data"]["metadata"]["channel_name"]
    removed = client.patch(
        f"/v1/workspaces/{project['slug']}/channels/{channel}",
        headers=headers,
        json={"status": "deleted"},
    )
    assert removed.status_code == 200, removed.text
    found = client.get("/v1/discover", headers=headers, params={"network": project["slug"]}).json()["data"]["channels"]
    assert all(row["address"] != f"channel/{channel}" for row in found)
