import os
import sys
import json
import webbrowser
from threading import Timer
from flask import Flask, render_template, request, jsonify, session
from pymongo import MongoClient
from pymongo.errors import ConnectionFailure, PyMongoError
from bson import ObjectId, json_util

app = Flask(__name__)
app.secret_key = os.urandom(24)

# Глобальний клієнт MongoDB та поточна адреса URI
mongo_client = None
current_uri = "mongodb://localhost:27017"

def try_parse_id(val):
    val_str = str(val).strip()
    # Спроба зконвертувати в ObjectId (24 шістнадцяткових символи)
    if len(val_str) == 24:
        try:
            return ObjectId(val_str)
        except Exception:
            pass
    # Спроба зконвертувати в число
    try:
        return int(val_str)
    except ValueError:
        pass
    return val_str

def get_client():
    global mongo_client
    if mongo_client is None:
        raise ConnectionError("Немає активного з'єднання з MongoDB.")
    return mongo_client

@app.after_request
def add_header(r):
    r.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
    r.headers["Pragma"] = "no-cache"
    r.headers["Expires"] = "0"
    r.headers["Cache-Control"] = "public, max-age=0"
    return r

@app.route("/")
def index():
    return render_template("index.html")

@app.route("/api/connect", methods=["POST"])
def connect():
    global mongo_client, current_uri
    data = request.json or {}
    uri = data.get("uri", "mongodb://localhost:27017").strip()
    if not uri:
        uri = "mongodb://localhost:27017"
    
    try:
        client = MongoClient(uri, serverSelectionTimeoutMS=5000)
        client.admin.command('ping')
        
        if mongo_client:
            try:
                mongo_client.close()
            except Exception:
                pass
        mongo_client = client
        current_uri = uri
        
        return jsonify({
            "success": True, 
            "message": "Успішно підключено до MongoDB!",
            "uri": current_uri
        })
    except (ConnectionFailure, PyMongoError) as e:
        return jsonify({
            "success": False, 
            "message": f"Помилка підключення: {str(e)}"
        }), 400

@app.route("/api/disconnect", methods=["POST"])
def disconnect():
    global mongo_client
    if mongo_client:
        try:
            mongo_client.close()
        except Exception:
            pass
        mongo_client = None
    return jsonify({"success": True, "message": "З'єднання розірвано."})

@app.route("/api/status", methods=["GET"])
def status():
    global mongo_client, current_uri
    connected = False
    if mongo_client:
        try:
            mongo_client.admin.command('ping')
            connected = True
        except Exception:
            mongo_client = None
    
    return jsonify({
        "connected": connected,
        "uri": current_uri if connected else None
    })

@app.route("/api/databases", methods=["GET"])
def get_databases():
    try:
        client = get_client()
        dbs = client.list_database_names()
        return jsonify({"success": True, "databases": dbs})
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

@app.route("/api/collections", methods=["GET"])
def get_collections():
    db_name = request.args.get("db")
    if not db_name:
        return jsonify({"success": False, "message": "Параметр 'db' обов'язковий"}), 400
    try:
        client = get_client()
        db = client[db_name]
        collections = db.list_collection_names()
        return jsonify({"success": True, "collections": collections})
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

@app.route("/api/collections/create", methods=["POST"])
def create_collection():
    data = request.json or {}
    db_name = data.get("db")
    coll_name = data.get("collection")
    if not db_name or not coll_name:
        return jsonify({"success": False, "message": "Параметри 'db' та 'collection' обов'язкові"}), 400
    try:
        client = get_client()
        db = client[db_name]
        db.create_collection(coll_name)
        return jsonify({"success": True, "message": f"Колекцію '{coll_name}' успішно створено!"})
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

@app.route("/api/documents/find", methods=["POST"])
def find_documents():
    data = request.json or {}
    db_name = data.get("db")
    coll_name = data.get("collection")
    filter_str = data.get("filter", "")
    limit = int(data.get("limit", 50))
    
    if not db_name or not coll_name:
        return jsonify({"success": False, "message": "Параметри 'db' та 'collection' обов'язкові"}), 400
    
    try:
        client = get_client()
        coll = client[db_name][coll_name]
        
        if filter_str and filter_str.strip():
            try:
                filter_obj = json_util.loads(filter_str)
            except Exception as je:
                return jsonify({"success": False, "message": f"Помилка синтаксису JSON-фільтра: {str(je)}"}), 400
        else:
            filter_obj = {}
            
        count = coll.count_documents(filter_obj)
        cursor = coll.find(filter_obj).limit(limit)
        docs = list(cursor)
        
        serialized_docs = json.loads(json_util.dumps(docs))
        
        return jsonify({
            "success": True,
            "total_count": count,
            "documents": serialized_docs
        })
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

@app.route("/api/documents/insert_one", methods=["POST"])
def insert_one():
    data = request.json or {}
    db_name = data.get("db")
    coll_name = data.get("collection")
    doc_str = data.get("document", "")
    
    if not db_name or not coll_name or not doc_str:
        return jsonify({"success": False, "message": "Параметри 'db', 'collection' та 'document' обов'язкові"}), 400
    
    try:
        doc_obj = json_util.loads(doc_str)
        if not isinstance(doc_obj, dict):
            return jsonify({"success": False, "message": "Документ має бути об'єктом JSON ({...})"}), 400
            
        client = get_client()
        coll = client[db_name][coll_name]
        result = coll.insert_one(doc_obj)
        
        return jsonify({
            "success": True,
            "message": "Документ успішно додано!",
            "inserted_id": str(result.inserted_id)
        })
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

@app.route("/api/documents/insert_many", methods=["POST"])
def insert_many():
    data = request.json or {}
    db_name = data.get("db")
    coll_name = data.get("collection")
    docs_str = data.get("documents", "")
    
    if not db_name or not coll_name or not docs_str:
        return jsonify({"success": False, "message": "Параметри 'db', 'collection' та 'documents' обов'язкові"}), 400
    
    try:
        docs_list = json_util.loads(docs_str)
        if not isinstance(docs_list, list):
            return jsonify({"success": False, "message": "Очікувався масив об'єктів JSON ([{...}, {...}])"}), 400
            
        client = get_client()
        coll = client[db_name][coll_name]
        result = coll.insert_many(docs_list)
        
        return jsonify({
            "success": True,
            "message": f"Групу документів додано! Кількість: {len(result.inserted_ids)}",
            "inserted_ids": [str(x) for x in result.inserted_ids]
        })
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

@app.route("/api/documents/update_one", methods=["POST"])
def update_one():
    data = request.json or {}
    db_name = data.get("db")
    coll_name = data.get("collection")
    doc_id = data.get("id")
    update_str = data.get("update_data", "")
    
    if not db_name or not coll_name or doc_id is None or not update_str:
        return jsonify({"success": False, "message": "Параметри 'db', 'collection', 'id' та 'update_data' обов'язкові"}), 400
    
    try:
        update_data = json_util.loads(update_str)
        if not isinstance(update_data, dict):
            return jsonify({"success": False, "message": "Дані оновлення мають бути об'єктом JSON ({...})"}), 400
            
        if not any(k.startswith('$') for k in update_data.keys()):
            update_query = {"$set": update_data}
        else:
            update_query = update_data

        client = get_client()
        coll = client[db_name][coll_name]
        
        query_id = try_parse_id(doc_id)
        result = coll.update_one({"_id": query_id}, update_query)
        
        if result.matched_count == 0 and isinstance(query_id, ObjectId):
            result = coll.update_one({"_id": str(doc_id)}, update_query)
            
        if result.matched_count == 0:
            return jsonify({"success": False, "message": "Документ з таким ідентифікатором не знайдено."}), 404
            
        return jsonify({
            "success": True,
            "message": "Документ оновлено успішно!",
            "modified_count": result.modified_count
        })
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

@app.route("/api/documents/delete_one", methods=["POST"])
def delete_one():
    data = request.json or {}
    db_name = data.get("db")
    coll_name = data.get("collection")
    doc_id = data.get("id")
    
    if not db_name or not coll_name or doc_id is None:
        return jsonify({"success": False, "message": "Параметри 'db', 'collection' та 'id' обов'язкові"}), 400
        
    try:
        client = get_client()
        coll = client[db_name][coll_name]
        
        query_id = try_parse_id(doc_id)
        result = coll.delete_one({"_id": query_id})
        
        if result.deleted_count == 0 and isinstance(query_id, ObjectId):
            result = coll.delete_one({"_id": str(doc_id)})
            
        if result.deleted_count == 0:
            return jsonify({"success": False, "message": "Документ не знайдено для видалення."}), 404
            
        return jsonify({"success": True, "message": "Документ видалено успішно!"})
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

@app.route("/api/documents/delete_many", methods=["POST"])
def delete_many():
    data = request.json or {}
    db_name = data.get("db")
    coll_name = data.get("collection")
    filter_str = data.get("filter", "")
    
    if not db_name or not coll_name:
        return jsonify({"success": False, "message": "Параметри 'db' та 'collection' обов'язкові"}), 400
        
    try:
        if filter_str and filter_str.strip():
            filter_obj = json_util.loads(filter_str)
        else:
            filter_obj = {}
            
        if not filter_obj:
            confirm = data.get("confirm", False)
            if not confirm:
                return jsonify({
                    "success": False, 
                    "needs_confirmation": True,
                    "message": "Ви намагаєтеся видалити всі документи в колекції. Будь ласка, підтвердіть дію."
                }), 200
                
        client = get_client()
        coll = client[db_name][coll_name]
        result = coll.delete_many(filter_obj)
        
        return jsonify({
            "success": True,
            "message": f"Видалення виконано! Вилучено документів: {result.deleted_count}"
        })
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

# ==========================================
# НОВІ ЕНДПОЇНТИ ДЛЯ ДОДАТКОВОГО ФУНКЦІОНАЛУ
# ==========================================

@app.route("/api/explain", methods=["POST"])
def explain_query():
    data = request.json or {}
    db_name = data.get("db")
    coll_name = data.get("collection")
    filter_str = data.get("filter", "")
    
    if not db_name or not coll_name:
        return jsonify({"success": False, "message": "Параметри 'db' та 'collection' обов'язкові"}), 400
        
    try:
        if filter_str and filter_str.strip():
            try:
                filter_obj = json_util.loads(filter_str)
            except Exception as je:
                return jsonify({"success": False, "message": f"Помилка синтаксису JSON-фільтра: {str(je)}"}), 400
        else:
            filter_obj = {}
            
        client = get_client()
        coll = client[db_name][coll_name]
        
        explanation = coll.find(filter_obj).explain()
        execution_stats = explanation.get("executionStats", {})
        
        stages = []
        def parse_stages(stage):
            if not stage:
                return
            stages.append(stage.get("stage", ""))
            input_stage = stage.get("inputStage")
            if input_stage:
                parse_stages(input_stage)
            input_stages = stage.get("inputStages", [])
            for s in input_stages:
                parse_stages(s)
                
        parse_stages(execution_stats.get("executionStages"))
        
        if not stages:
            query_planner = explanation.get("queryPlanner", {})
            winning_plan = query_planner.get("winningPlan", {})
            parse_stages(winning_plan)
            
        is_index_used = any(s in ["IXSCAN", "IXSCAN_FETCH"] for s in stages)
        is_coll_scan = "COLLSCAN" in stages
        
        summary = {
            "executionTimeMillis": execution_stats.get("executionTimeMillis", 0),
            "totalKeysExamined": execution_stats.get("totalKeysExamined", 0),
            "totalDocsExamined": execution_stats.get("totalDocsExamined", 0),
            "nReturned": execution_stats.get("nReturned", 0),
            "stages": list(set(stages)),
            "isIndexUsed": is_index_used,
            "isCollScan": is_coll_scan
        }
        
        full_explain = json.loads(json_util.dumps(explanation))
        return jsonify({"success": True, "explain": full_explain, "summary": summary})
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

@app.route("/api/aggregate", methods=["POST"])
def run_aggregation():
    data = request.json or {}
    db_name = data.get("db")
    coll_name = data.get("collection")
    pipeline_str = data.get("pipeline", "[]").strip()
    
    if not db_name or not coll_name:
        return jsonify({"success": False, "message": "Параметри 'db' та 'collection' обов'язкові"}), 400
        
    try:
        if not pipeline_str:
            pipeline_str = "[]"
        try:
            pipeline = json_util.loads(pipeline_str)
        except Exception as je:
            return jsonify({"success": False, "message": f"Помилка синтаксису JSON-агрегації: {str(je)}"}), 400
            
        if not isinstance(pipeline, list):
            return jsonify({"success": False, "message": "Конвеєр агрегації має бути масивом (списком) об'єктів JSON: [{...}, {...}]"}), 400
            
        client = get_client()
        coll = client[db_name][coll_name]
        
        cursor = coll.aggregate(pipeline)
        results = []
        for doc in cursor:
            results.append(json.loads(json_util.dumps(doc)))
            if len(results) >= 200:
                break
                
        return jsonify({"success": True, "results": results})
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500


@app.route("/api/collection/stats", methods=["GET"])
def get_collection_stats():
    db_name = request.args.get("db")
    coll_name = request.args.get("collection")
    if not db_name or not coll_name:
        return jsonify({"success": False, "message": "Параметри 'db' та 'collection' обов'язкові"}), 400
        
    try:
        client = get_client()
        db = client[db_name]
        
        # Спроба отримати статистику через агрегацію $collStats
        try:
            agg_stats = list(db[coll_name].aggregate([{"$collStats": {"storageStats": {}}}]))[0]
            storage = agg_stats.get("storageStats", {})
        except Exception:
            try:
                storage = db.command("collStats", coll_name)
            except Exception:
                storage = {}

        # Витягуємо ключові метрики
        count = storage.get("count", db[coll_name].count_documents({}))
        size = storage.get("size", 0)  # Розмір даних
        avg_obj_size = storage.get("avgObjSize", 0)
        index_size = storage.get("totalIndexSize", 0)
        
        return jsonify({
            "success": True,
            "stats": {
                "count": count,
                "size": size,
                "avgObjSize": avg_obj_size,
                "totalIndexSize": index_size
            }
        })
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

@app.route("/api/collection/schema", methods=["GET"])
def get_collection_schema():
    db_name = request.args.get("db")
    coll_name = request.args.get("collection")
    if not db_name or not coll_name:
        return jsonify({"success": False, "message": "Параметри 'db' та 'collection' обов'язкові"}), 400
        
    try:
        client = get_client()
        coll = client[db_name][coll_name]
        
        # Беремо перші 100 документів для аналізу схеми
        docs = list(coll.find().limit(100))
        if not docs:
            return jsonify({"success": True, "schema": []})
            
        fields_analysis = {}
        total_docs = len(docs)
        
        for doc in docs:
            for key, val in doc.items():
                if key not in fields_analysis:
                    fields_analysis[key] = {"types": set(), "count": 0}
                fields_analysis[key]["count"] += 1
                
                # Визначення типу даних
                val_type = type(val).__name__
                if isinstance(val, ObjectId):
                    val_type = "ObjectId"
                elif isinstance(val, dict):
                    val_type = "Object"
                elif isinstance(val, list):
                    val_type = "Array"
                elif isinstance(val, bool):
                    val_type = "Boolean"
                elif isinstance(val, (int, float)):
                    val_type = "Number"
                elif val is None:
                    val_type = "Null"
                elif isinstance(val, str):
                    val_type = "String"
                    
                fields_analysis[key]["types"].add(val_type)
                
        schema_list = []
        for key, val in fields_analysis.items():
            schema_list.append({
                "field": key,
                "types": list(val["types"]),
                "occurrence": round((val["count"] / total_docs) * 100, 1),
                "count": val["count"]
            })
            
        # Сортуємо від найчастіших до найрідших
        schema_list.sort(key=lambda x: x["occurrence"], reverse=True)
        
        return jsonify({"success": True, "schema": schema_list})
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

@app.route("/api/indexes", methods=["GET"])
def get_indexes():
    db_name = request.args.get("db")
    coll_name = request.args.get("collection")
    if not db_name or not coll_name:
        return jsonify({"success": False, "message": "Параметри 'db' та 'collection' обов'язкові"}), 400
        
    try:
        client = get_client()
        coll = client[db_name][coll_name]
        indexes = list(coll.list_indexes())
        
        serialized = json.loads(json_util.dumps(indexes))
        return jsonify({"success": True, "indexes": serialized})
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

@app.route("/api/indexes/create", methods=["POST"])
def create_index():
    data = request.json or {}
    db_name = data.get("db")
    coll_name = data.get("collection")
    field = data.get("field")
    direction = int(data.get("direction", 1))
    unique = bool(data.get("unique", False))
    
    if not db_name or not coll_name or not field:
        return jsonify({"success": False, "message": "Параметри 'db', 'collection' та 'field' обов'язкові"}), 400
        
    try:
        client = get_client()
        coll = client[db_name][coll_name]
        index_name = coll.create_index([(field, direction)], unique=unique)
        return jsonify({"success": True, "message": f"Індекс '{index_name}' успішно створено!"})
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

@app.route("/api/indexes/delete", methods=["POST"])
def delete_index():
    data = request.json or {}
    db_name = data.get("db")
    coll_name = data.get("collection")
    index_name = data.get("name")
    
    if not db_name or not coll_name or not index_name:
        return jsonify({"success": False, "message": "Параметри 'db', 'collection' та 'name' обов'язкові"}), 400
        
    try:
        client = get_client()
        coll = client[db_name][coll_name]
        coll.drop_index(index_name)
        return jsonify({"success": True, "message": f"Індекс '{index_name}' успішно видалено!"})
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

@app.route("/api/documents/import", methods=["POST"])
def import_documents():
    data = request.json or {}
    db_name = data.get("db")
    coll_name = data.get("collection")
    docs_str = data.get("documents", "")
    
    if not db_name or not coll_name or not docs_str:
        return jsonify({"success": False, "message": "Параметри 'db', 'collection' та 'documents' обов'язкові"}), 400
        
    try:
        docs_list = json_util.loads(docs_str)
        if isinstance(docs_list, dict):
            docs_list = [docs_list]
        elif not isinstance(docs_list, list):
            return jsonify({"success": False, "message": "Некоректний формат JSON. Очікувався об'єкт або масив об'єктів."}), 400
            
        client = get_client()
        coll = client[db_name][coll_name]
        result = coll.insert_many(docs_list)
        return jsonify({
            "success": True,
            "message": f"Успішно імпортовано документів: {len(result.inserted_ids)}"
        })
    except Exception as e:
        return jsonify({"success": False, "message": f"Помилка імпорту: {str(e)}"}), 500

@app.route("/api/documents/export", methods=["POST"])
def export_documents():
    data = request.json or {}
    db_name = data.get("db")
    coll_name = data.get("collection")
    filter_str = data.get("filter", "")
    
    if not db_name or not coll_name:
        return jsonify({"success": False, "message": "Параметри 'db' та 'collection' обов'язкові"}), 400
        
    try:
        if filter_str and filter_str.strip():
            filter_obj = json_util.loads(filter_str)
        else:
            filter_obj = {}
            
        client = get_client()
        coll = client[db_name][coll_name]
        docs = list(coll.find(filter_obj))
        
        # Конвертуємо BSON у красивий JSON-рядок
        exported_str = json_util.dumps(docs, indent=4, ensure_ascii=False)
        
        return jsonify({
            "success": True,
            "filename": f"{coll_name}_export.json",
            "content": exported_str
        })
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

@app.route("/api/seed", methods=["POST"])
def seed_database():
    try:
        client = get_client()
        db = client["ShopDB"]
        
        # Колекція Товари (products)
        products_coll = db["products"]
        products_data = [
            { "_id": "prod_001", "name": "Ноутбук ASUS ROG", "category": "Електроніка", "price": 45000, "stock": 12, "rating": 4.8 },
            { "_id": "prod_002", "name": "Смартфон Samsung S23", "category": "Електроніка", "price": 32000, "stock": 25, "rating": 4.6 },
            { "_id": "prod_003", "name": "Кавомашина Philips", "category": "Побутова техніка", "price": 18000, "stock": 5, "rating": 4.2 },
            { "_id": "prod_004", "name": "Бездротові навушники Sony", "category": "Електроніка", "price": 8500, "stock": 40, "rating": 4.5 },
            { "_id": "prod_005", "name": "Монітор Dell 27\"", "category": "Електроніка", "price": 11200, "stock": 15, "rating": 4.7 }
        ]
        db.drop_collection("products")
        products_coll.insert_many(products_data)

        # Колекція Покупці (customers)
        customers_coll = db["customers"]
        customers_data = [
            { "_id": "cust_101", "name": "Олександр Шевченко", "email": "alex.shev@ukr.net", "age": 28, "city": "Київ", "status": "active" },
            { "_id": "cust_102", "name": "Марія Коваленко", "email": "m.kovalenko@gmail.com", "age": 34, "city": "Львів", "status": "active" },
            { "_id": "cust_103", "name": "Дмитро Бондар", "email": "d_bondar@i.ua", "age": 19, "city": "Харків", "status": "inactive" }
        ]
        db.drop_collection("customers")
        customers_coll.insert_many(customers_data)
        
        return jsonify({
            "success": True,
            "message": "Тестову базу даних 'ShopDB' створено успішно! Колекції: 'products' та 'customers'.",
            "db": "ShopDB",
            "collection": "products"
        })
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

def open_browser():
    webbrowser.open_new("http://127.0.0.1:5000/")

if __name__ == "__main__":
    Timer(1.5, open_browser).start()
    app.run(host="127.0.0.1", port=5000, debug=False)
